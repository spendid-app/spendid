import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { MemberRole } from "@spendid/shared";
import { migrateToLatest } from "../src/db/migrator";
import { inSavepoint } from "../src/db/transaction";
import type { GroupMembership, MemberLink } from "../src/models/memberships";
import type { GroupWriteDependencies, GroupWriteScope } from "../src/services/group-writes";
import { runGroupWrite } from "../src/services/group-writes";
import { appendLogEntries, logEntry } from "../src/services/log-entries";
import { MediaFiles } from "../src/storage/media-files";
import { ApiError } from "../src/utils/errors";
import { DATABASE_KINDS, openEmptyDatabase } from "./db/databases";
import type { TestDatabase } from "./db/databases";
import { FIXTURE_NOW, insertBareGroup, insertParticipantRow, linkMember } from "./group-rows";
import { deleteGroup, removeMember } from "./groups";
import { fixedIdSequence } from "./ids";
import { recordingListener } from "./log-advances";
import type { RecordingListener } from "./log-advances";
import { rejectionOf } from "./rejection";

const nextId = fixedIdSequence();

class WorkFailure extends Error {}

/** Writes one `group` row to the log of the group of a write. */
async function appendGroupRow(scope: GroupWriteScope<MemberLink | undefined>): Promise<void> {
  await appendLogEntries(scope.trx, scope.groupId, [logEntry("group", scope.groupId, "upsert", scope.log)]);
}

function apiErrorCode(reason: unknown): string | undefined {
  return reason instanceof ApiError ? reason.code : undefined;
}

describe.each(DATABASE_KINDS)("group writes on %s", (kind) => {
  const storageDir = mkdtempSync(join(tmpdir(), "spendid-group-writes-"));
  const files = new MediaFiles(storageDir);
  let database: TestDatabase;
  let recording: RecordingListener;

  function dependencies(): GroupWriteDependencies {
    recording = recordingListener();

    return { db: database.db, onGroupLogAdvanced: recording.listener, files };
  }

  /** Writes a group with one member of a role, and returns the membership the middleware would read. */
  async function memberOfNewGroup(role: MemberRole): Promise<GroupMembership> {
    const groupId = nextId();
    const participantId = nextId();
    const userId = nextId();

    await insertBareGroup(database.db, groupId);
    await insertParticipantRow(database.db, groupId, { id: participantId, name: "Alice" });
    await linkMember(database.db, groupId, participantId, userId);
    await setRole(groupId, userId, role);

    return { userId, group: { id: groupId, title: "Trip", currency: "EUR" }, role, participantId };
  }

  async function setRole(groupId: string, userId: string, role: MemberRole): Promise<void> {
    await database.db
      .updateTable("memberships")
      .set({ role })
      .where("group_id", "=", groupId)
      .where("user_id", "=", userId)
      .execute();
  }

  async function readChangeSeq(groupId: string): Promise<number> {
    const group = await database.db
      .selectFrom("groups")
      .select("change_seq")
      .where("id", "=", groupId)
      .executeTakeFirstOrThrow();

    return group.change_seq;
  }

  async function isStored(key: string): Promise<boolean> {
    try {
      await files.read(key);

      return true;
    } catch {
      return false;
    }
  }

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
  });

  afterAll(async () => {
    await database.destroy();
    rmSync(storageDir, { recursive: true, force: true });
  });

  test("announces the last row once, after the commit", async () => {
    const membership = await memberOfNewGroup("member");
    const deps = dependencies();
    const seqsSeenByListener: Promise<number>[] = [];
    const listener = deps.onGroupLogAdvanced;

    await runGroupWrite(
      {
        ...deps,
        onGroupLogAdvanced: (groupId, lastSeq, formerMemberIds): void => {
          seqsSeenByListener.push(readChangeSeq(groupId));
          listener(groupId, lastSeq, formerMemberIds);
        },
      },
      {
        kind: "member",
        membership,
        now: FIXTURE_NOW,
        work: async (scope) => {
          await appendGroupRow(scope);
          await appendGroupRow(scope);
        },
      },
    );

    expect(recording.advances).toEqual([{ groupId: membership.group.id, lastSeq: 2, formerMemberIds: [] }]);
    expect(await Promise.all(seqsSeenByListener)).toEqual([2]);
  });

  test("announces nothing for a write that is rolled back", async () => {
    const membership = await memberOfNewGroup("member");
    const deps = dependencies();

    const reason = await rejectionOf(
      runGroupWrite(deps, {
        kind: "member",
        membership,
        now: FIXTURE_NOW,
        work: async (scope) => {
          await appendGroupRow(scope);
          throw new WorkFailure("The work fails after its log row.");
        },
      }),
    );

    expect(reason).toBeInstanceOf(WorkFailure);
    expect(recording.advances).toEqual([]);
    expect(await readChangeSeq(membership.group.id)).toBe(0);
  });

  test("announces nothing for a write without a log row", async () => {
    const membership = await memberOfNewGroup("member");
    const deps = dependencies();

    const result = await runGroupWrite(deps, {
      kind: "member",
      membership,
      now: FIXTURE_NOW,
      work: async () => await Promise.resolve("done"),
    });

    expect(result).toBe("done");
    expect(recording.advances).toEqual([]);
  });

  test("leaves out the rows of a savepoint that is rolled back", async () => {
    const membership = await memberOfNewGroup("member");
    const deps = dependencies();

    await runGroupWrite(deps, {
      kind: "member",
      membership,
      now: FIXTURE_NOW,
      work: async (scope) => {
        const reason = await rejectionOf(
          inSavepoint(scope.trx, async () => {
            await appendGroupRow(scope);
            throw new WorkFailure("The part fails after its log row.");
          }),
        );

        expect(reason).toBeInstanceOf(WorkFailure);
      },
    });

    expect(recording.advances).toEqual([]);
  });

  test("tells the accounts that the write took out of the group", async () => {
    const membership = await memberOfNewGroup("owner");
    const formerMemberId = nextId();
    const deps = dependencies();

    await runGroupWrite(deps, {
      kind: "owner",
      membership,
      now: FIXTURE_NOW,
      work: async (scope) => {
        scope.tellFormerMember(formerMemberId);
        await appendGroupRow(scope);
      },
    });

    expect(recording.advances).toEqual([
      { groupId: membership.group.id, lastSeq: 1, formerMemberIds: [formerMemberId] },
    ]);
  });

  test("removes the files only once the write is committed", async () => {
    const membership = await memberOfNewGroup("member");
    const key = await files.write(new Uint8Array([1, 2, 3]));
    let storedBeforeCommit = false;

    await runGroupWrite(dependencies(), {
      kind: "member",
      membership,
      now: FIXTURE_NOW,
      work: async (scope) => {
        scope.removeFilesAfterCommit([key]);
        storedBeforeCommit = await isStored(key);
      },
    });

    expect(storedBeforeCommit).toBe(true);
    expect(await isStored(key)).toBe(false);
  });

  test("keeps the files of a write that is rolled back", async () => {
    const membership = await memberOfNewGroup("member");
    const key = await files.write(new Uint8Array([1, 2, 3]));

    await rejectionOf(
      runGroupWrite(dependencies(), {
        kind: "member",
        membership,
        now: FIXTURE_NOW,
        work: async (scope) => {
          scope.removeFilesAfterCommit([key]);
          await Promise.resolve();
          throw new WorkFailure("The work fails after it removed the files.");
        },
      }),
    );

    expect(await isStored(key)).toBe(true);
  });

  test("reads the role of the owner again under the lock", async () => {
    const membership = await memberOfNewGroup("owner");
    let ran = false;

    await setRole(membership.group.id, membership.userId, "member");

    const reason = await rejectionOf(
      runGroupWrite(dependencies(), {
        kind: "owner",
        membership,
        now: FIXTURE_NOW,
        work: async () => {
          ran = await Promise.resolve(true);
        },
      }),
    );

    expect(apiErrorCode(reason)).toBe("forbidden");
    expect(ran).toBe(false);
  });

  test("gives the role and participant read under the lock", async () => {
    const membership = await memberOfNewGroup("owner");

    const link = await runGroupWrite(dependencies(), {
      kind: "member",
      membership,
      now: FIXTURE_NOW,
      work: async (scope) => await Promise.resolve(scope.link),
    });

    expect(link).toEqual({ role: "owner", participantId: membership.participantId });
  });

  test("answers 404, never that the group was deleted, to a member removed before the lock", async () => {
    const membership = await memberOfNewGroup("member");
    let ran = false;

    await removeMember(database.db, membership.group.id, membership.userId);
    await deleteGroup(database.db, membership.group.id);

    const reason = await rejectionOf(
      runGroupWrite(dependencies(), {
        kind: "member",
        membership,
        now: FIXTURE_NOW,
        work: async () => {
          ran = await Promise.resolve(true);
        },
      }),
    );

    expect(apiErrorCode(reason)).toBe("not_found");
    expect(ran).toBe(false);
  });

  test("answers 404 for an invitation to a group that is gone", async () => {
    const groupId = nextId();

    const reason = await rejectionOf(
      runGroupWrite(dependencies(), {
        kind: "invitation",
        invitation: { groupId, token: groupId },
        userId: nextId(),
        now: FIXTURE_NOW,
        work: async () => {
          await Promise.resolve();
        },
      }),
    );

    expect(apiErrorCode(reason)).toBe("not_found");
  });

  test("answers 404 for an invitation whose token no longer leads to the group", async () => {
    const membership = await memberOfNewGroup("owner");

    const reason = await rejectionOf(
      runGroupWrite(dependencies(), {
        kind: "invitation",
        invitation: { groupId: membership.group.id, token: "revoked" },
        userId: nextId(),
        now: FIXTURE_NOW,
        work: async () => {
          await Promise.resolve();
        },
      }),
    );

    expect(apiErrorCode(reason)).toBe("not_found");
  });

  test("announces a write by invitation", async () => {
    const membership = await memberOfNewGroup("owner");
    const deps = dependencies();

    await runGroupWrite(deps, {
      kind: "invitation",
      invitation: { groupId: membership.group.id, token: membership.group.id },
      userId: nextId(),
      now: FIXTURE_NOW,
      work: appendGroupRow,
    });

    expect(recording.advances.map((advance) => advance.lastSeq)).toEqual([1]);
  });

  test("announces a new group once it is locked and logged", async () => {
    const groupId = nextId();
    const deps = dependencies();

    await runGroupWrite(deps, {
      kind: "new",
      groupId,
      userId: nextId(),
      now: FIXTURE_NOW,
      work: async (scope) => {
        await insertBareGroup(scope.trx, groupId);
        await scope.lockNewGroup();
        await appendGroupRow(scope);
      },
    });

    expect(recording.advances.map((advance) => advance.lastSeq)).toEqual([1]);
  });

  test("announces nothing for a new group that the write never locks, as a replayed creation", async () => {
    const groupId = nextId();
    const deps = dependencies();

    await insertBareGroup(database.db, groupId);
    await runGroupWrite(deps, {
      kind: "new",
      groupId,
      userId: nextId(),
      now: FIXTURE_NOW,
      work: async () => {
        await Promise.resolve();
      },
    });

    expect(recording.advances).toEqual([]);
  });

  test("refuses to lock again a group that the write already holds", async () => {
    const membership = await memberOfNewGroup("member");

    const reason = await rejectionOf(
      runGroupWrite(dependencies(), {
        kind: "member",
        membership,
        now: FIXTURE_NOW,
        work: async (scope) => {
          await scope.lockNewGroup();
        },
      }),
    );

    expect(reason).toBeInstanceOf(Error);
    expect(apiErrorCode(reason)).toBeUndefined();
  });
});
