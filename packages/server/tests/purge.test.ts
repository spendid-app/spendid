import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { APPLIED_MUTATION_RETENTION_DAYS, TOMBSTONE_RETENTION_DAYS } from "@spendid/shared";
import { migrateToLatest } from "../src/db/migrator";
import type { Group } from "../src/models/groups";
import { PURGE_JOB_TYPE, serverJobDefinitions } from "../src/services/job-definitions";
import { JobRunner } from "../src/services/job-runner";
import { purgeExpiredData } from "../src/services/purge";
import { MS_PER_DAY, MS_PER_MINUTE } from "../src/utils/time";
import { createAccountsApp, requestAs, signUpAccount } from "./accounts";
import type { TestAccount } from "./accounts";
import { DATABASE_KINDS, openEmptyDatabase } from "./db/databases";
import type { TestDatabase } from "./db/databases";
import { errorCode } from "./error-body";
import { evenExpense } from "./expense-mutations";
import { groupPath, ownerGroup, readLog } from "./group-api";
import { FIXTURE_NOW } from "./group-rows";
import { fixedIdSequence } from "./ids";
import { mutationOf } from "./mutation-batches";
import { readChangesPage, expenseDelete, expenseUpsert, postMutations } from "./sync-api";

/** Signing up the account of the file hashes a password on each database. */
const SETUP_TIMEOUT_MS = 30_000;

const TOMBSTONE_RETENTION_MS = TOMBSTONE_RETENTION_DAYS * MS_PER_DAY;

const APPLIED_MUTATION_RETENTION_MS = APPLIED_MUTATION_RETENTION_DAYS * MS_PER_DAY;

/**
 * Time between the starts of two tests, far beyond the retention delays.
 *
 * Each test starts with a purge at its start time, which removes what the tests before it left, so that what a purge
 * of the test removes is only what the test wrote.
 */
const TEST_SPACING_MS = 10 * TOMBSTONE_RETENTION_MS;

/** Time between two writes of a test, so that each one has a time of its own. */
const STEP_MS = MS_PER_MINUTE;

/** Tables of the rows of a group, which a purged group takes with it. */
const GROUP_TABLES = [
  "participants",
  "categories",
  "memberships",
  "expenses",
  "expense_payers",
  "expense_shares",
  "change_log",
  "applied_mutations",
] as const;

const nextId = fixedIdSequence();

/** Group with two expenses, both deleted, the first one step before the second. */
type GroupWithTombstones = {
  readonly group: Group;
  readonly firstId: string;
  readonly secondId: string;
  /** Time the first expense was deleted. */
  readonly firstDeletedAt: number;
};

describe.each(DATABASE_KINDS)("purge on %s", (kind) => {
  let database: TestDatabase;
  let app: OpenAPIHono;
  let owner: TestAccount;
  let clock = FIXTURE_NOW;

  async function countRows(table: (typeof GROUP_TABLES)[number], groupId: string): Promise<number> {
    const rows = await database.db.selectFrom(table).select("group_id").where("group_id", "=", groupId).execute();

    return rows.length;
  }

  async function groupRowCounts(groupId: string): Promise<number[]> {
    return await Promise.all(GROUP_TABLES.map(async (table) => await countRows(table, groupId)));
  }

  async function readExpenseIds(groupId: string): Promise<string[]> {
    const rows = await database.db.selectFrom("expenses").select("id").where("group_id", "=", groupId).execute();

    return rows.map((row) => row.id).toSorted();
  }

  /** Creates a group with two expenses, then deletes the first one, and the second one a step later. */
  async function groupWithTombstones(): Promise<GroupWithTombstones> {
    const [group] = await ownerGroup(app, database.db, owner, nextId());
    const firstId = nextId();
    const secondId = nextId();
    const expense = evenExpense(group.participantId, [group.participantId]);

    await postMutations(app, owner, group.id, [
      expenseUpsert(nextId, firstId, expense),
      expenseUpsert(nextId, secondId, expense),
    ]);
    clock += STEP_MS;

    const firstDeletedAt = clock;

    await postMutations(app, owner, group.id, [expenseDelete(nextId, firstId, 1)]);
    clock += STEP_MS;
    await postMutations(app, owner, group.id, [expenseDelete(nextId, secondId, 1)]);

    return {
      group,
      firstId,
      secondId,
      firstDeletedAt,
    };
  }

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
    app = createAccountsApp(database, {
      rateLimits: {},
      now: () => clock,
    });
    owner = await signUpAccount(app, database, "Owner");
  }, SETUP_TIMEOUT_MS);

  beforeEach(async () => {
    clock += TEST_SPACING_MS;
    await purgeExpiredData(database.db, clock);
  });

  afterAll(async () => {
    await database.destroy();
  });

  test("removes an expense deleted over 90 days ago with its payers and shares, not one deleted since", async () => {
    const { group, firstId, secondId, firstDeletedAt } = await groupWithTombstones();
    const atDelay = await purgeExpiredData(database.db, firstDeletedAt + TOMBSTONE_RETENTION_MS);
    const pastDelay = await purgeExpiredData(database.db, firstDeletedAt + TOMBSTONE_RETENTION_MS + 1);

    expect([atDelay.expenses, pastDelay.expenses]).toEqual([0, 1]);
    expect(await readExpenseIds(group.id)).toEqual([secondId]);
    expect(
      await database.db.selectFrom("expense_shares").select("expense_id").where("expense_id", "=", firstId).execute(),
    ).toEqual([]);
    expect(
      await database.db.selectFrom("expense_payers").select("expense_id").where("expense_id", "=", firstId).execute(),
    ).toEqual([]);
  });

  test("keeps every log row and min_valid_seq; the deletion row of a purged expense keeps its summary", async () => {
    const { group, firstId, firstDeletedAt } = await groupWithTombstones();
    const logBefore = await readLog(database.db, group.id);
    const counterBefore = await database.db
      .selectFrom("groups")
      .select(["change_seq", "min_valid_seq"])
      .where("id", "=", group.id)
      .executeTakeFirstOrThrow();

    await purgeExpiredData(database.db, firstDeletedAt + TOMBSTONE_RETENTION_MS + 1);

    const page = await readChangesPage(app, owner, group.id, { since: 0 });
    const purgedEntries = page.changes.filter((change) => change.entityId === firstId);

    expect(await readLog(database.db, group.id)).toEqual(logBefore);
    expect(
      await database.db
        .selectFrom("groups")
        .select(["change_seq", "min_valid_seq"])
        .where("id", "=", group.id)
        .executeTakeFirstOrThrow(),
    ).toEqual(counterBefore);
    expect(purgedEntries.map((change) => [change.op, change.rev, change.data, change.summary])).toEqual([
      [
        "upsert",
        null,
        null,
        {
          title: "Dinner",
          amountMinor: "3000",
        },
      ],
      [
        "delete",
        null,
        null,
        {
          title: "Dinner",
          amountMinor: "3000",
        },
      ],
    ]);
  });

  test("removes the stored results of mutations applied more than 90 days ago", async () => {
    const { group, firstDeletedAt } = await groupWithTombstones();
    const report = await purgeExpiredData(database.db, firstDeletedAt + APPLIED_MUTATION_RETENTION_MS + 1);
    const kept = await database.db
      .selectFrom("applied_mutations")
      .select("applied_at")
      .where("group_id", "=", group.id)
      .execute();

    expect(report.appliedMutations).toBe(3);
    expect(kept.map((row) => row.applied_at)).toEqual([firstDeletedAt + STEP_MS]);
  });

  test("removes a group deleted more than 90 days ago with all its rows; its former members then get 404", async () => {
    const [purged] = await ownerGroup(app, database.db, owner, nextId());
    const [recent] = await ownerGroup(app, database.db, owner, nextId());

    await postMutations(app, owner, purged.id, [
      expenseUpsert(nextId, nextId(), evenExpense(purged.participantId, [purged.participantId])),
    ]);

    const deletedAt = clock;

    expect((await requestAs(app, "DELETE", groupPath(purged.id), owner.token)).status).toBe(204);
    clock += STEP_MS;
    expect((await requestAs(app, "DELETE", groupPath(recent.id), owner.token)).status).toBe(204);

    const report = await purgeExpiredData(database.db, deletedAt + TOMBSTONE_RETENTION_MS + 1);
    const purgedRead = await requestAs(app, "GET", groupPath(purged.id), owner.token);
    const recentRead = await requestAs(app, "GET", groupPath(recent.id), owner.token);

    expect(report.groups).toBe(1);
    expect(await database.db.selectFrom("groups").select("id").where("id", "=", purged.id).execute()).toEqual([]);
    expect(await groupRowCounts(purged.id)).toEqual(GROUP_TABLES.map(() => 0));
    expect([purgedRead.status, await errorCode(purgedRead)]).toEqual([404, "not_found"]);
    expect([recentRead.status, await errorCode(recentRead)]).toEqual([410, "group_deleted"]);
  });

  test("leaves the currency of a group locked once its only expenses are purged", async () => {
    const { group, firstDeletedAt } = await groupWithTombstones();

    await purgeExpiredData(database.db, firstDeletedAt + TOMBSTONE_RETENTION_MS + STEP_MS + 1);

    const [result] = await postMutations(app, owner, group.id, [
      mutationOf("group.update", {
        mutationId: nextId(),
        baseRev: group.rev,
        currencyCode: "USD",
      }),
    ]);

    expect(await readExpenseIds(group.id)).toEqual([]);
    expect(result).toMatchObject({
      status: "rejected",
      code: "currency_locked",
    });
  });

  test("removes nothing more when it runs again", async () => {
    const { firstDeletedAt } = await groupWithTombstones();
    const later = firstDeletedAt + TOMBSTONE_RETENTION_MS + STEP_MS + 1;
    const first = await purgeExpiredData(database.db, later);
    const second = await purgeExpiredData(database.db, later);

    expect(first.expenses).toBe(2);
    expect(second).toEqual({
      groups: 0,
      expenses: 0,
      appliedMutations: 0,
    });
  });

  test("runs as a recurring job of the queue, once a day", async () => {
    const { group, firstDeletedAt } = await groupWithTombstones();
    const purgeAt = firstDeletedAt + TOMBSTONE_RETENTION_MS + STEP_MS + 1;
    const runner = new JobRunner({
      database,
      definitions: serverJobDefinitions({
        db: database.db,
        now: () => purgeAt,
      }),
      now: () => purgeAt,
    });

    expect(await runner.poll()).toBe(1);
    expect(await readExpenseIds(group.id)).toEqual([]);
    expect(
      await database.db
        .selectFrom("jobs")
        .select(["state", "run_at"])
        .where("type", "=", PURGE_JOB_TYPE)
        .orderBy("run_at")
        .execute(),
    ).toEqual([
      {
        state: "done",
        run_at: purgeAt,
      },
      {
        state: "queued",
        run_at: purgeAt + MS_PER_DAY,
      },
    ]);
  });
});
