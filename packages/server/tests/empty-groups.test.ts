import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { DEFAULT_SERVER_LIMITS, EMPTY_GROUP_RETENTION_DAYS, TOMBSTONE_RETENTION_DAYS } from "@spendid/shared";
import { migrateToLatest } from "../src/db/migrator";
import { listGroupsEmptyBefore } from "../src/repositories/empty-groups";
import { deleteEmptyGroups, deleteGroupIfEmpty } from "../src/services/empty-groups";
import type { EmptyGroupsDependencies } from "../src/services/empty-groups";
import { joinGroup } from "../src/services/group-join";
import { readInvitation } from "../src/services/invitations";
import { EMPTY_GROUPS_JOB_TYPE, serverJobDefinitions } from "../src/services/job-definitions";
import { JobRunner } from "../src/services/job-runner";
import { ignoreLogAdvance } from "../src/services/log-entries";
import { purgeExpiredData } from "../src/services/purge";
import { MediaFiles } from "../src/storage/media-files";
import { ApiError } from "../src/utils/errors";
import { MS_PER_DAY } from "../src/utils/time";
import { newJoinToken } from "../src/utils/tokens";
import { createAccountsApp, requestAs, signUpAccount } from "./accounts";
import type { TestAccount } from "./accounts";
import { DATABASE_KINDS, openEmptyDatabase } from "./db/databases";
import type { TestDatabase } from "./db/databases";
import { evenExpense, upsertExpense } from "./expense-mutations";
import { groupPath, ownerGroup } from "./group-api";
import { fixedIdSequence } from "./ids";
import { writeAfterFirstSelectFrom } from "./interleaved-write";
import { joinPath } from "./invitation-api";
import { onlyJobType } from "./job-types";
import { rejectionOf } from "./rejection";
import { uploadPhoto } from "./sync-api";

/** Signing up the accounts of the file hashes passwords on each database. */
const SETUP_TIMEOUT_MS = 30_000;

const START = Date.UTC(2026, 9, 1, 8);

const DELAY_MS = EMPTY_GROUP_RETENTION_DAYS * MS_PER_DAY;

const nextId = fixedIdSequence();

/** Group created through the API by an account, with the token of its invitation link. */
type EmptiedGroup = {
  readonly id: string;
  readonly token: string;
};

describe.each(DATABASE_KINDS)("deletion of empty groups on %s", (kind) => {
  const root = mkdtempSync(join(tmpdir(), "spendid-empty-groups-"));
  const storageDir = join(root, "media");
  const files = new MediaFiles(storageDir);
  const dependencies = (): EmptyGroupsDependencies => ({
    db: database.db,
    files,
  });
  let database: TestDatabase;
  let app: OpenAPIHono;
  let owner: TestAccount;
  let joiner: TestAccount;
  let clockTime = START;

  /** Sets the clock of the application, at which it writes the log rows of the joins and departures. */
  function at(time: number): void {
    clockTime = time;
  }

  async function leave(account: TestAccount, groupId: string): Promise<void> {
    expect((await requestAs(app, "POST", groupPath(groupId, "/leave"), account.token)).status).toBe(204);
  }

  async function joinAs(account: TestAccount, token: string): Promise<void> {
    const response = await requestAs(app, "POST", joinPath(token), account.token, { newParticipantName: "Joiner" });

    expect(response.status).toBe(200);
  }

  /** Creates a group of the owner, which it leaves at a time, the group then left without a member. */
  async function groupLeftAt(time: number): Promise<EmptiedGroup> {
    at(START);

    const [group, token] = await ownerGroup(app, database.db, owner, nextId());

    at(time);
    await leave(owner, group.id);

    return {
      id: group.id,
      token,
    };
  }

  async function groupExists(groupId: string): Promise<boolean> {
    const row = await database.db.selectFrom("groups").select("id").where("id", "=", groupId).executeTakeFirst();

    return row !== undefined;
  }

  async function insertGroupWithoutMember(createdAt: number, deletedAt: number | null): Promise<string> {
    const id = nextId();

    await database.db
      .insertInto("groups")
      .values({
        id,
        title: "Never joined",
        currency: "EUR",
        join_token: newJoinToken(),
        created_at: createdAt,
        deleted_at: deletedAt,
      })
      .execute();

    return id;
  }

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
    app = createAccountsApp(database, {
      rateLimits: {},
      now: () => clockTime,
      storageDir,
    });
    owner = await signUpAccount(app, database, "Owner");
    joiner = await signUpAccount(app, database, "Joiner");
  }, SETUP_TIMEOUT_MS);

  afterAll(async () => {
    await database.destroy();
    rmSync(root, {
      recursive: true,
      force: true,
    });
  });

  test("a group left by its last member is deleted once the delay is over, not before", async () => {
    const leftAt = START + MS_PER_DAY;
    const group = await groupLeftAt(leftAt);

    expect(await deleteEmptyGroups(dependencies(), leftAt + DELAY_MS - 1)).toBe(0);
    expect(await groupExists(group.id)).toBe(true);
    expect(await deleteEmptyGroups(dependencies(), leftAt + DELAY_MS)).toBe(1);
    expect(await groupExists(group.id)).toBe(false);
    expect(
      await database.db.selectFrom("participants").select("id").where("group_id", "=", group.id).execute(),
    ).toEqual([]);
  });

  test("a group that never had a member counts from its creation", async () => {
    const createdAt = START + 2 * MS_PER_DAY;
    const groupId = await insertGroupWithoutMember(createdAt, null);

    expect(await deleteEmptyGroups(dependencies(), createdAt + DELAY_MS - 1)).toBe(0);
    expect(await deleteEmptyGroups(dependencies(), createdAt + DELAY_MS)).toBe(1);
    expect(await groupExists(groupId)).toBe(false);
  });

  test("a join in between keeps the group, and the delay counts again from the last departure", async () => {
    const leftAt = START + 3 * MS_PER_DAY;
    const group = await groupLeftAt(leftAt);
    const leftAgainAt = leftAt + 20 * MS_PER_DAY;

    at(leftAt + 10 * MS_PER_DAY);
    await joinAs(joiner, group.token);

    expect(await deleteEmptyGroups(dependencies(), leftAt + DELAY_MS)).toBe(0);

    at(leftAgainAt);
    await leave(joiner, group.id);

    expect(await deleteEmptyGroups(dependencies(), leftAt + DELAY_MS)).toBe(0);
    expect(await groupExists(group.id)).toBe(true);
    expect(await deleteEmptyGroups(dependencies(), leftAgainAt + DELAY_MS)).toBe(1);
    expect(await groupExists(group.id)).toBe(false);
  });

  test("a join after the job listed the group keeps it, checked again under the group lock", async () => {
    const leftAt = START + 4 * MS_PER_DAY;
    const group = await groupLeftAt(leftAt);
    const emptyBefore = leftAt + 1;

    expect(await listGroupsEmptyBefore(database.db, emptyBefore)).toContain(group.id);

    at(leftAt + 1);
    await joinAs(joiner, group.token);

    expect(await deleteGroupIfEmpty(dependencies(), group.id, emptyBefore)).toBe(false);
    expect(await groupExists(group.id)).toBe(true);
  });

  test("a join that read the invitation link before the job erased the group answers not_found", async () => {
    const leftAt = START + 8 * MS_PER_DAY;
    const group = await groupLeftAt(leftAt);
    const invitation = await readInvitation(database.db, group.token);

    await deleteEmptyGroups(dependencies(), leftAt + DELAY_MS);

    expect(await groupExists(group.id)).toBe(false);

    const reason = await rejectionOf(
      joinGroup(
        database.db,
        invitation,
        joiner.userId,
        { newParticipantName: "Joiner" },
        DEFAULT_SERVER_LIMITS,
        leftAt + DELAY_MS,
        ignoreLogAdvance,
      ),
    );

    expect(reason).toBeInstanceOf(ApiError);
    expect(reason).toMatchObject({ code: "not_found" });
  });

  test("the purge passes over a group that the job erased once the purge listed its deleted expenses", async () => {
    at(START);

    const [group] = await ownerGroup(app, database.db, owner, nextId());
    const expenseId = nextId();
    const leftAt = START + 9 * MS_PER_DAY;
    const purgeAt = leftAt + TOMBSTONE_RETENTION_DAYS * MS_PER_DAY + 1;

    await upsertExpense(database.db, group.id, {
      entityId: expenseId,
      expense: evenExpense(group.participantId, [group.participantId]),
    });
    await database.db
      .updateTable("expenses")
      .set({ deleted_at: leftAt })
      .where("group_id", "=", group.id)
      .where("id", "=", expenseId)
      .execute();
    at(leftAt);
    await leave(owner, group.id);

    const eraseOnceListed = writeAfterFirstSelectFrom("expenses", async () => {
      await deleteEmptyGroups(dependencies(), purgeAt);
    });

    await purgeExpiredData(
      {
        db: database.db.withPlugin(eraseOnceListed),
        files,
      },
      purgeAt,
    );

    expect(await groupExists(group.id)).toBe(false);
  });

  test("removes the files of the photos of the group once it is gone", async () => {
    at(START);

    const [group] = await ownerGroup(app, database.db, owner, nextId());
    const expenseId = nextId();

    await upsertExpense(database.db, group.id, {
      entityId: expenseId,
      expense: evenExpense(group.participantId, [group.participantId]),
    });
    await uploadPhoto(app, owner, group.id, expenseId);

    const keys = await database.db
      .selectFrom("media")
      .select(["storage_key", "thumb_key"])
      .where("group_id", "=", group.id)
      .execute();
    const paths = keys.flatMap((row) => [row.storage_key, row.thumb_key]).map((key) => join(storageDir, key));
    const leftAt = START + 5 * MS_PER_DAY;

    at(leftAt);
    await leave(owner, group.id);

    expect(paths.map((path) => existsSync(path))).toEqual([true, true]);
    expect(await deleteEmptyGroups(dependencies(), leftAt + DELAY_MS)).toBe(1);
    expect(paths.map((path) => existsSync(path))).toEqual([false, false]);
  });

  test("leaves a deleted group to the purge", async () => {
    const groupId = await insertGroupWithoutMember(START, START);

    expect(await deleteEmptyGroups(dependencies(), START + 10 * DELAY_MS)).toBe(0);
    expect(await groupExists(groupId)).toBe(true);
  });

  test("running it twice deletes nothing more", async () => {
    const leftAt = START + 6 * MS_PER_DAY;
    const kept = await groupLeftAt(leftAt + MS_PER_DAY);

    await groupLeftAt(leftAt);

    expect(await deleteEmptyGroups(dependencies(), leftAt + DELAY_MS)).toBe(1);
    expect(await deleteEmptyGroups(dependencies(), leftAt + DELAY_MS)).toBe(0);
    expect(await groupExists(kept.id)).toBe(true);
    expect(await deleteEmptyGroups(dependencies(), leftAt + MS_PER_DAY + DELAY_MS)).toBe(1);
  });

  test("runs as a recurring job of the queue, once a day", async () => {
    const leftAt = START + 7 * MS_PER_DAY;
    const group = await groupLeftAt(leftAt);
    const runAt = leftAt + DELAY_MS;
    const runner = new JobRunner({
      database,
      definitions: onlyJobType(
        serverJobDefinitions({
          db: database.db,
          files,
          now: () => runAt,
        }),
        EMPTY_GROUPS_JOB_TYPE,
      ),
      now: () => runAt,
    });

    expect(await runner.poll()).toBe(1);
    expect(await groupExists(group.id)).toBe(false);
    expect(
      await database.db
        .selectFrom("jobs")
        .select(["state", "run_at"])
        .where("type", "=", EMPTY_GROUPS_JOB_TYPE)
        .orderBy("run_at")
        .execute(),
    ).toEqual([
      {
        state: "done",
        run_at: runAt,
      },
      {
        state: "queued",
        run_at: runAt + MS_PER_DAY,
      },
    ]);
  });
});
