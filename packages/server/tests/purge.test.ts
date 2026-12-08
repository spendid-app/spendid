import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { APPLIED_MUTATION_RETENTION_DAYS, TOMBSTONE_RETENTION_DAYS } from "@spendid/shared";
import { migrateToLatest } from "../src/db/migrator";
import type { Group } from "../src/models/groups";
import type { Media } from "../src/models/media";
import { PURGE_JOB_TYPE, serverJobDefinitions } from "../src/services/job-definitions";
import { JobRunner } from "../src/services/job-runner";
import { purgeExpiredData } from "../src/services/purge";
import type { PurgeDependencies, PurgeReport } from "../src/services/purge";
import { MediaFiles } from "../src/storage/media-files";
import { MS_PER_DAY, MS_PER_MINUTE } from "../src/utils/time";
import { TEST_STORAGE_DIR, createAccountsApp, requestAs, signUpAccount } from "./accounts";
import type { TestAccount } from "./accounts";
import { DATABASE_KINDS, openEmptyDatabase } from "./db/databases";
import type { TestDatabase } from "./db/databases";
import { deletePhotosAgain, refuseToDeletePhotos } from "./db/failing-store";
import { actingAfter, orderedSelectOf } from "./db/interleaved";
import { errorCode } from "./error-body";
import { evenExpense } from "./expense-mutations";
import { groupPath, ownerGroup, readLog } from "./group-api";
import { FIXTURE_NOW } from "./group-rows";
import { fixedIdSequence } from "./ids";
import { onlyJobType } from "./job-types";
import { captureLogs, stopCapturingLogs } from "./logs";
import { mutationOf } from "./mutation-batches";
import { rejectionOf } from "./rejection";
import { readChangesPage, expenseDelete, expenseUpsert, postMutations, uploadPhoto } from "./sync-api";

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
  "media",
  "change_log",
  "applied_mutations",
] as const;

const nextId = fixedIdSequence();

const files = new MediaFiles(TEST_STORAGE_DIR);

/** Group with two expenses, both deleted, the first one step before the second. */
type GroupWithTombstones = {
  readonly group: Group;
  readonly firstId: string;
  readonly secondId: string;
  /** Time the first expense was deleted. */
  readonly firstDeletedAt: number;
};

/** Group with a photo on each of three expenses: one deleted, one deleted a step later and one kept. */
type GroupWithPhotos = {
  readonly group: Group;
  readonly first: Media;
  readonly second: Media;
  readonly kept: Media;
  /** Time the expense of the first photo was deleted. */
  readonly firstDeletedAt: number;
};

async function isStored(key: string): Promise<boolean> {
  return await Bun.file(join(TEST_STORAGE_DIR, key)).exists();
}

async function storedCount(keys: readonly string[]): Promise<number> {
  return (await Promise.all(keys.map(isStored))).filter(Boolean).length;
}

describe.each(DATABASE_KINDS)("purge on %s", (kind) => {
  let database: TestDatabase;
  let app: OpenAPIHono;
  let owner: TestAccount;
  let clock = FIXTURE_NOW;

  /** Runs one purge of the database of the file, with the media files of its application unless others are given. */
  async function purge(now: number, mediaFiles: PurgeDependencies["files"] = files): Promise<PurgeReport> {
    return await purgeExpiredData(
      {
        db: database.db,
        files: mediaFiles,
      },
      now,
    );
  }

  async function groupWithPhotos(): Promise<GroupWithPhotos> {
    const [group] = await ownerGroup(app, database.db, owner, nextId());
    const firstId = nextId();
    const secondId = nextId();
    const keptId = nextId();
    const expense = evenExpense(group.participantId, [group.participantId]);

    await postMutations(app, owner, group.id, [
      expenseUpsert(nextId, firstId, expense),
      expenseUpsert(nextId, secondId, expense),
      expenseUpsert(nextId, keptId, expense),
    ]);

    const first = await uploadPhoto(app, owner, group.id, firstId);
    const second = await uploadPhoto(app, owner, group.id, secondId);
    const kept = await uploadPhoto(app, owner, group.id, keptId);

    clock += STEP_MS;

    const firstDeletedAt = clock;

    await postMutations(app, owner, group.id, [expenseDelete(nextId, firstId, 1)]);
    clock += STEP_MS;
    await postMutations(app, owner, group.id, [expenseDelete(nextId, secondId, 1)]);

    return {
      group,
      first,
      second,
      kept,
      firstDeletedAt,
    };
  }

  /** Deletes a group through the API as its owner, at the current time. */
  async function deleteGroup(groupId: string): Promise<number> {
    expect((await requestAs(app, "DELETE", groupPath(groupId), owner.token)).status).toBe(204);

    return clock;
  }

  async function photoIds(groupId: string): Promise<string[]> {
    const rows = await database.db.selectFrom("media").select("id").where("group_id", "=", groupId).execute();

    return rows.map((row) => row.id).toSorted();
  }

  /** Reads the keys of the two stored files of each photo, while its row is still there. */
  async function fileKeys(...photos: readonly Media[]): Promise<string[]> {
    const rows = await database.db
      .selectFrom("media")
      .select(["storage_key", "thumb_key"])
      .where(
        "id",
        "in",
        photos.map((photo) => photo.id),
      )
      .execute();

    expect(rows).toHaveLength(photos.length);

    return rows.flatMap((row) => [row.storage_key, row.thumb_key]);
  }

  /** Reads the keys that a row of any group references although their file is gone. */
  async function missingFiles(): Promise<string[]> {
    const rows = await database.db.selectFrom("media").select(["storage_key", "thumb_key"]).execute();
    const keys = rows.flatMap((row) => [row.storage_key, row.thumb_key]);
    const stored = await Promise.all(keys.map(isStored));

    return keys.filter((_, index) => stored[index] !== true);
  }

  async function countRowsReferencing(keys: readonly string[]): Promise<number> {
    const rows = await database.db
      .selectFrom("media")
      .select("id")
      .where((where) => where.or([where("storage_key", "in", keys), where("thumb_key", "in", keys)]))
      .execute();

    return rows.length;
  }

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
    await purge(clock);
  });

  afterEach(stopCapturingLogs);

  afterAll(async () => {
    await database.destroy();
  });

  test("removes an expense deleted over 90 days ago with its payers and shares, not one deleted since", async () => {
    const { group, firstId, secondId, firstDeletedAt } = await groupWithTombstones();
    const atDelay = await purge(firstDeletedAt + TOMBSTONE_RETENTION_MS);
    const pastDelay = await purge(firstDeletedAt + TOMBSTONE_RETENTION_MS + 1);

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

    await purge(firstDeletedAt + TOMBSTONE_RETENTION_MS + 1);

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
          type: "expense",
          title: "Dinner",
          amountMinor: "3000",
        },
      ],
      [
        "delete",
        null,
        null,
        {
          type: "expense",
          title: "Dinner",
          amountMinor: "3000",
        },
      ],
    ]);
  });

  test("removes the stored results of mutations applied more than 90 days ago", async () => {
    const { group, firstDeletedAt } = await groupWithTombstones();
    const report = await purge(firstDeletedAt + APPLIED_MUTATION_RETENTION_MS + 1);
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

    const report = await purge(deletedAt + TOMBSTONE_RETENTION_MS + 1);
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

    await purge(firstDeletedAt + TOMBSTONE_RETENTION_MS + STEP_MS + 1);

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
    const first = await purge(later);
    const second = await purge(later);

    expect(first.expenses).toBe(2);
    expect(second).toEqual({
      groups: 0,
      expenses: 0,
      appliedMutations: 0,
    });
  });

  test("removes the photos of the expenses it purges with their files, and keeps those of the others", async () => {
    const { group, first, second, kept, firstDeletedAt } = await groupWithPhotos();
    const purgedKeys = await fileKeys(first);
    const keptKeys = await fileKeys(second, kept);

    await purge(firstDeletedAt + TOMBSTONE_RETENTION_MS + 1);

    expect(await photoIds(group.id)).toEqual([second.id, kept.id].toSorted());
    expect(await storedCount(purgedKeys)).toBe(0);
    expect(await storedCount(keptKeys)).toBe(keptKeys.length);
  });

  test("removes the files of every photo of a purged group, and of no other group", async () => {
    const purged = await groupWithPhotos();
    const purgedKeys = await fileKeys(purged.first, purged.second, purged.kept);
    const deletedAt = await deleteGroup(purged.group.id);

    clock += STEP_MS;

    const other = await groupWithPhotos();
    const otherKeys = await fileKeys(other.first, other.second, other.kept);

    await purge(deletedAt + TOMBSTONE_RETENTION_MS + 1);

    expect(await photoIds(purged.group.id)).toEqual([]);
    expect(await storedCount(purgedKeys)).toBe(0);
    expect(await storedCount(otherKeys)).toBe(otherKeys.length);
  });

  test("keeps a group no longer deleted when its turn comes, and the photo of its live expense", async () => {
    const { group, kept } = await groupWithPhotos();
    const keys = await fileKeys(kept);
    const deletedAt = await deleteGroup(group.id);
    const revivedAfterListing = actingAfter(database.db, orderedSelectOf("groups"), async () => {
      await database.db.updateTable("groups").set({ deleted_at: null }).where("id", "=", group.id).execute();
    });

    const report = await purgeExpiredData(
      {
        db: revivedAfterListing,
        files,
      },
      deletedAt + TOMBSTONE_RETENTION_MS + 1,
    );

    expect(report.groups).toBe(0);
    expect(await database.db.selectFrom("groups").select("id").where("id", "=", group.id).execute()).toHaveLength(1);
    // Its deleted expenses are past their retention too, and go as those of any group.
    expect(await photoIds(group.id)).toEqual([kept.id]);
    expect(await storedCount(keys)).toBe(keys.length);
  });

  test("removes files only once no committed row references them", async () => {
    const purged = await groupWithPhotos();

    await deleteGroup(purged.group.id);
    clock += STEP_MS;

    const other = await groupWithPhotos();
    const removals: { files: number; rows: number }[] = [];

    await purge(other.firstDeletedAt + TOMBSTONE_RETENTION_MS + 1, {
      remove: async (keys) => {
        removals.push({
          files: keys.length,
          rows: await countRowsReferencing(keys),
        });
        await files.remove(keys);
      },
    });

    expect(removals).toEqual([
      {
        files: 6,
        rows: 0,
      },
      {
        files: 2,
        rows: 0,
      },
    ]);
  });

  test("keeps the photos and their files when the purge of an expense fails, and removes them next time", async () => {
    captureLogs("error");

    const { group, first, second, kept, firstDeletedAt } = await groupWithPhotos();
    const keys = await fileKeys(first, second, kept);
    const purgeAt = firstDeletedAt + TOMBSTONE_RETENTION_MS + 1;

    await refuseToDeletePhotos(database.db, kind);

    try {
      await rejectionOf(purge(purgeAt));
    } finally {
      await deletePhotosAgain(database.db, kind);
    }

    expect(await readExpenseIds(group.id)).toHaveLength(3);
    expect(await photoIds(group.id)).toHaveLength(3);
    expect(await storedCount(keys)).toBe(keys.length);
    expect(await purge(purgeAt)).toMatchObject({ expenses: 1 });
    expect(await photoIds(group.id)).toHaveLength(2);
    expect(await missingFiles()).toEqual([]);
  });

  test("keeps the photos and their files when the purge of a group fails", async () => {
    captureLogs("error");

    const { group, first, second, kept } = await groupWithPhotos();
    const keys = await fileKeys(first, second, kept);
    const deletedAt = await deleteGroup(group.id);

    await refuseToDeletePhotos(database.db, kind);

    try {
      await rejectionOf(purge(deletedAt + TOMBSTONE_RETENTION_MS + 1));
    } finally {
      await deletePhotosAgain(database.db, kind);
    }

    expect(await photoIds(group.id)).toHaveLength(3);
    expect(await storedCount(keys)).toBe(keys.length);
  });

  /** Runs a purge while the photos of one group refuse to go, and reads the errors it logs. */
  async function purgeFailingFor(groupId: string, now: number): Promise<unknown[]> {
    const logs = captureLogs("error");

    await refuseToDeletePhotos(database.db, kind, groupId);

    try {
      await rejectionOf(purge(now));
    } finally {
      await deletePhotosAgain(database.db, kind);
    }

    return logs.parsed().map((line) => line.level);
  }

  test("goes on past a group it cannot remove, with the other groups, the expenses and the results", async () => {
    const failing = await groupWithPhotos();
    const failingDeletedAt = await deleteGroup(failing.group.id);

    clock += STEP_MS;

    const removed = await groupWithPhotos();
    const removedDeletedAt = await deleteGroup(removed.group.id);

    clock += STEP_MS;

    const live = await groupWithPhotos();
    // Past the retention of both deleted groups, of the first deleted expense and of the results applied before it.
    const purgeAt = live.firstDeletedAt + TOMBSTONE_RETENTION_MS + 1;

    expect(removedDeletedAt).toBeGreaterThan(failingDeletedAt);
    const levels = await purgeFailingFor(failing.group.id, purgeAt);

    expect(await photoIds(failing.group.id)).toHaveLength(3);
    expect(await database.db.selectFrom("groups").select("id").where("id", "=", removed.group.id).execute()).toEqual(
      [],
    );
    expect(await photoIds(live.group.id)).toEqual([live.second.id, live.kept.id].toSorted());
    expect(
      await database.db
        .selectFrom("applied_mutations")
        .select("applied_at")
        .where("group_id", "=", live.group.id)
        .where("applied_at", "<", purgeAt - APPLIED_MUTATION_RETENTION_MS)
        .execute(),
    ).toEqual([]);
    // Once for its removal, once for its expenses.
    expect(levels).toEqual(["ERROR", "ERROR"]);
  });

  test("goes on past a group whose expenses it cannot purge", async () => {
    const failing = await groupWithPhotos();
    const other = await groupWithPhotos();
    const purgeAt = other.firstDeletedAt + TOMBSTONE_RETENTION_MS + 1;

    const levels = await purgeFailingFor(failing.group.id, purgeAt);

    expect(await readExpenseIds(failing.group.id)).toHaveLength(3);
    expect(await readExpenseIds(other.group.id)).toHaveLength(2);
    expect(levels).toEqual(["ERROR"]);
  });

  test("stops between two groups once told to, and purges nothing after that", async () => {
    const first = await groupWithPhotos();

    await deleteGroup(first.group.id);
    clock += STEP_MS;

    const second = await groupWithPhotos();
    const deletedAt = await deleteGroup(second.group.id);
    const stop = new AbortController();

    await rejectionOf(
      purgeExpiredData(
        {
          db: database.db,
          files: {
            remove: async (keys) => {
              stop.abort();
              await files.remove(keys);
            },
          },
        },
        deletedAt + TOMBSTONE_RETENTION_MS + 1,
        stop.signal,
      ),
    );

    expect(await photoIds(first.group.id)).toEqual([]);
    expect(await readExpenseIds(second.group.id)).toHaveLength(3);
    expect(await photoIds(second.group.id)).toHaveLength(3);
  });

  test("gives the purge job the signal of its runner", async () => {
    const { group, firstDeletedAt } = await groupWithPhotos();
    const definition = serverJobDefinitions({
      db: database.db,
      files,
      now: () => firstDeletedAt + TOMBSTONE_RETENTION_MS + 1,
    })[PURGE_JOB_TYPE];

    await rejectionOf(
      definition?.run(
        {
          id: nextId(),
          type: PURGE_JOB_TYPE,
          payload: "{}",
          attempts: 1,
        },
        AbortSignal.abort(),
      ) ?? Promise.resolve(),
    );

    expect(await readExpenseIds(group.id)).toHaveLength(3);
  });

  test("leaves no row pointing to a missing file when the server stops while it removes files", async () => {
    captureLogs("error");

    const { group, firstDeletedAt } = await groupWithPhotos();
    const purgeAt = firstDeletedAt + TOMBSTONE_RETENTION_MS + 1;

    await rejectionOf(
      purge(purgeAt, {
        remove: async (keys) => {
          await files.remove(keys.slice(0, 1));
          throw new Error("The test stops the server here.");
        },
      }),
    );

    expect(await missingFiles()).toEqual([]);

    await purge(purgeAt);

    expect(await photoIds(group.id)).toHaveLength(2);
    expect(await missingFiles()).toEqual([]);
  });

  test("runs as a recurring job of the queue, once a day", async () => {
    const { group, first, second, firstDeletedAt } = await groupWithPhotos();
    const purgedKeys = await fileKeys(first, second);
    const purgeAt = firstDeletedAt + TOMBSTONE_RETENTION_MS + STEP_MS + 1;
    const runner = new JobRunner({
      database,
      definitions: onlyJobType(
        serverJobDefinitions({
          db: database.db,
          files,
          now: () => purgeAt,
        }),
        PURGE_JOB_TYPE,
      ),
      now: () => purgeAt,
    });

    expect(await runner.poll()).toBe(1);
    expect(await readExpenseIds(group.id)).toHaveLength(1);
    expect(await storedCount(purgedKeys)).toBe(0);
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
