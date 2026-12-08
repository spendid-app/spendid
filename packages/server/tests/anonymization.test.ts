import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { migrateToLatest } from "../src/db/migrator";
import { groupSchema } from "../src/models/groups";
import { invitationPreviewSchema } from "../src/models/invitations";
import { anonymizeMember, drawFormerSuffix } from "../src/services/anonymization";
import type { SuffixDraw } from "../src/services/anonymization";
import { API_PREFIX } from "../src/utils/openapi";
import { bearer, createAccountsApp, requestAs, signUpAccount } from "./accounts";
import type { TestAccount } from "./accounts";
import { DATABASE_KINDS, openEmptyDatabase } from "./db/databases";
import type { TestDatabase } from "./db/databases";
import { createGroupAs, ownerGroup, readLog, roles } from "./group-api";
import { insertExpenseRow } from "./group-rows";
import { fixedIdSequence } from "./ids";
import { ignoreLogAdvance, recordingListener } from "./log-advances";
import { rejectionOf } from "./rejection";

/** Signing up and signing in the accounts of the file hashes passwords on each database. */
const SETUP_TIMEOUT_MS = 60_000;

const NOW = 1_764_000_000_000;

const LATER = NOW + 1000;

const FORMER_NAME = /^former-[a-z0-9]{4}$/;

/** Participant of a group as stored, with the columns the anonymization changes. */
type ParticipantRow = {
  readonly name: string;
  readonly name_key: string;
  readonly archived: boolean;
  readonly anonymized: boolean;
  readonly rev: number;
};

/** Group created through the API, with the participant of each member by account. */
type TestGroup = {
  readonly id: string;
  readonly token: string;
  readonly participants: ReadonlyMap<string, string>;
};

const nextId = fixedIdSequence();

/** Draws the given suffixes in order, then fails, so that a test knows every name drawn. */
function scriptedDraws(...suffixes: readonly string[]): SuffixDraw {
  const queue = [...suffixes];

  return () => {
    const next = queue.shift();

    if (next === undefined) {
      throw new Error("The test drew more names than it scripted.");
    }

    return next;
  };
}

function participantOf(group: TestGroup, account: TestAccount): string {
  return group.participants.get(account.userId) ?? "";
}

/** Draw that fails, to break an anonymization once its transaction has started. */
function failingDraw(): string {
  throw new Error("The draw failed.");
}

describe("drawFormerSuffix", () => {
  test("draws four lowercase letters or digits", () => {
    const suffixes = Array.from({ length: 50 }, drawFormerSuffix);

    expect(suffixes.every((suffix) => /^[a-z0-9]{4}$/.test(suffix))).toBe(true);
    expect(new Set(suffixes).size).toBeGreaterThan(1);
  });
});

describe.each(DATABASE_KINDS)("anonymization of a deleted account on %s", (kind) => {
  let database: TestDatabase;
  let app: OpenAPIHono;
  let owner: TestAccount;
  let bruno: TestAccount;
  let carol: TestAccount;

  /** Creates a group of the owner, which each account joins in turn with a participant of its own. */
  async function groupOf(members: readonly TestAccount[]): Promise<TestGroup> {
    const [group, token] = await ownerGroup(app, database.db, owner, nextId());
    const joined = await Promise.all(
      members.map(async (member, index) => {
        const response = await requestAs(app, "POST", `${API_PREFIX}/invitations/${token}/join`, member.token, {
          newParticipantName: `Member ${index + 1}`,
        });

        return [member.userId, groupSchema.parse(await response.json()).participantId] as const;
      }),
    );

    return {
      id: group.id,
      token,
      participants: new Map([[owner.userId, group.participantId], ...joined]),
    };
  }

  async function readParticipant(groupId: string, participantId: string): Promise<ParticipantRow> {
    return await database.db
      .selectFrom("participants")
      .select(["name", "name_key", "archived", "anonymized", "rev"])
      .where("group_id", "=", groupId)
      .where("id", "=", participantId)
      .executeTakeFirstOrThrow();
  }

  async function setJoinedAt(groupId: string, account: TestAccount, joinedAt: number): Promise<void> {
    await database.db
      .updateTable("memberships")
      .set({ joined_at: joinedAt })
      .where("group_id", "=", groupId)
      .where("user_id", "=", account.userId)
      .execute();
  }

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
    app = createAccountsApp(database, {
      rateLimits: {},
      now: () => NOW,
    });
    owner = await signUpAccount(app, database, "Owner");
    bruno = await signUpAccount(app, database, "Bruno");
    carol = await signUpAccount(app, database, "Carol");
  }, SETUP_TIMEOUT_MS);

  afterAll(async () => {
    await database.destroy();
  });

  test("renames the participant former- and four characters, archives and flags it, and removes the membership", async () => {
    const group = await groupOf([bruno]);
    const participantId = participantOf(group, bruno);
    const before = (await readLog(database.db, group.id)).length;
    const { listener, advances } = recordingListener();

    expect(await anonymizeMember(database.db, group.id, bruno.userId, LATER, listener)).toBe(true);

    const participant = await readParticipant(group.id, participantId);
    const log = (await readLog(database.db, group.id)).slice(before);

    expect(participant.name).toMatch(FORMER_NAME);
    expect(participant).toEqual({
      name: participant.name,
      name_key: participant.name,
      archived: true,
      anonymized: true,
      rev: 2,
    });
    expect(await roles(database.db, group.id)).toEqual({ [owner.userId]: "owner" });
    expect(log.map((row) => [row.entity, row.entity_id, row.op, row.actor_user_id, row.created_at])).toEqual([
      ["participant", participantId, "upsert", null, LATER],
      ["membership", bruno.userId, "delete", null, LATER],
    ]);
    expect(log.every((row) => !row.summary.includes("Bruno") && !row.summary.includes("Member"))).toBe(true);
    expect(advances).toEqual([
      {
        groupId: group.id,
        lastSeq: before + 2,
        formerMemberIds: [],
      },
    ]);
  });

  test("forgets the author of the expenses of the account, deleted ones included, without a revision or a log row", async () => {
    const group = await groupOf([bruno]);
    const authors = [
      [nextId(), bruno.userId, null],
      [nextId(), bruno.userId, LATER],
      [nextId(), owner.userId, null],
    ] as const;

    await Promise.all(
      authors.map(async ([id, userId, deletedAt]) => {
        await insertExpenseRow(database.db, group.id, {
          id,
          payerId: participantOf(group, bruno),
          deletedAt,
        });
        await database.db.updateTable("expenses").set({ created_by: userId }).where("id", "=", id).execute();
      }),
    );
    const before = (await readLog(database.db, group.id)).length;

    await anonymizeMember(database.db, group.id, bruno.userId, LATER, ignoreLogAdvance);

    const expenses = await database.db
      .selectFrom("expenses")
      .select(["id", "created_by", "rev"])
      .where("group_id", "=", group.id)
      .orderBy("id")
      .execute();

    expect(expenses).toEqual([
      {
        id: authors[0][0],
        created_by: null,
        rev: 1,
      },
      {
        id: authors[1][0],
        created_by: null,
        rev: 1,
      },
      {
        id: authors[2][0],
        created_by: owner.userId,
        rev: 1,
      },
    ]);
    expect((await readLog(database.db, group.id)).slice(before).map((row) => row.entity)).toEqual([
      "participant",
      "membership",
    ]);
  });

  test("draws again while the group has a participant of that name, so two deleted accounts get two names", async () => {
    const group = await groupOf([bruno, carol]);

    await database.db
      .insertInto("participants")
      .values({
        id: nextId(),
        group_id: group.id,
        name: "Former-WXYZ",
        name_key: "former-wxyz",
        archived: true,
      })
      .execute();
    await anonymizeMember(database.db, group.id, bruno.userId, LATER, ignoreLogAdvance, scriptedDraws("abcd"));
    await anonymizeMember(
      database.db,
      group.id,
      carol.userId,
      LATER,
      ignoreLogAdvance,
      scriptedDraws("abcd", "wxyz", "efgh"),
    );

    expect((await readParticipant(group.id, participantOf(group, bruno))).name).toBe("former-abcd");
    expect((await readParticipant(group.id, participantOf(group, carol))).name).toBe("former-efgh");
  });

  test("passes the ownership of a deleted owner to the member who joined first", async () => {
    const group = await groupOf([bruno, carol]);

    await setJoinedAt(group.id, owner, NOW);
    await setJoinedAt(group.id, carol, NOW + 1);
    await setJoinedAt(group.id, bruno, NOW + 2);

    const before = (await readLog(database.db, group.id)).length;

    await anonymizeMember(database.db, group.id, owner.userId, LATER, ignoreLogAdvance);

    const log = (await readLog(database.db, group.id)).slice(before);

    expect(await roles(database.db, group.id)).toEqual({
      [bruno.userId]: "member",
      [carol.userId]: "owner",
    });
    expect(log.map((row) => [row.entity, row.entity_id, row.op, row.summary])).toEqual([
      [
        "participant",
        participantOf(group, owner),
        "upsert",
        JSON.stringify({ fields: ["name", "archived", "anonymized"] }),
      ],
      [
        "membership",
        carol.userId,
        "upsert",
        JSON.stringify({
          participantId: participantOf(group, carol),
          role: "owner",
        }),
      ],
      ["membership", owner.userId, "delete", JSON.stringify({ participantId: participantOf(group, owner) })],
    ]);
  });

  test("breaks a tie between members who joined at the same time by the smaller account identifier", async () => {
    const group = await groupOf([bruno, carol]);

    await setJoinedAt(group.id, bruno, NOW + 1);
    await setJoinedAt(group.id, carol, NOW + 1);
    await anonymizeMember(database.db, group.id, owner.userId, LATER, ignoreLogAdvance);

    const heir = [bruno.userId, carol.userId].toSorted()[0] ?? "";

    expect((await roles(database.db, group.id))[heir]).toBe("owner");
  });

  test("leaves the group without members after its last one, and the first account to join it becomes owner", async () => {
    const dave = await signUpAccount(app, database, "Dave");
    const group = await createGroupAs(app, dave.token, {
      id: nextId(),
      title: "Solo",
      currencyCode: "EUR",
    });
    const { join_token: token } = await database.db
      .selectFrom("groups")
      .select("join_token")
      .where("id", "=", group.id)
      .executeTakeFirstOrThrow();

    await anonymizeMember(database.db, group.id, dave.userId, LATER, ignoreLogAdvance);
    await database.db.deleteFrom("users").where("id", "=", dave.userId).execute();

    const preview = await app.request(`${API_PREFIX}/invitations/${token}`, { headers: bearer(bruno.token) });
    const join = await requestAs(app, "POST", `${API_PREFIX}/invitations/${token}/join`, bruno.token, {
      newParticipantName: "Bruno",
    });

    expect(await roles(database.db, group.id)).toEqual({ [bruno.userId]: "owner" });
    expect(invitationPreviewSchema.parse(await preview.json()).participants).toEqual([]);
    expect(groupSchema.parse(await join.json()).role).toBe("owner");
  });

  test("does nothing for an account that is not a member of the group", async () => {
    const group = await groupOf([]);
    const before = await readLog(database.db, group.id);
    const { listener, advances } = recordingListener();

    expect(await anonymizeMember(database.db, group.id, bruno.userId, LATER, listener)).toBe(false);
    expect(await readLog(database.db, group.id)).toEqual(before);
    expect(advances).toEqual([]);
  });

  test("writes all or nothing: a failure leaves the participant, the membership and the log as they were", async () => {
    const group = await groupOf([bruno]);
    const participantId = participantOf(group, bruno);
    const before = await readLog(database.db, group.id);
    const { listener, advances } = recordingListener();

    await rejectionOf(anonymizeMember(database.db, group.id, bruno.userId, LATER, listener, failingDraw));

    expect(advances).toEqual([]);

    expect(await readParticipant(group.id, participantId)).toMatchObject({
      name: "Member 1",
      archived: false,
      anonymized: false,
      rev: 1,
    });
    expect((await roles(database.db, group.id))[bruno.userId]).toBe("member");
    expect(await readLog(database.db, group.id)).toEqual(before);
  });
});
