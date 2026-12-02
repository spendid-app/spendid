import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import type { Transaction } from "kysely";
import { migrateToLatest } from "../../src/db/migrator";
import type { Database, Executor } from "../../src/db/schema";
import { inSavepoint, LostSavepointError, readTransaction, writeTransaction } from "../../src/db/transaction";
import { appendLogEntry } from "../../src/repositories/change-log";
import type { LogEntry } from "../../src/repositories/change-log";
import { captureLogs, stopCapturingLogs } from "../logs";
import { rejectionOf } from "../rejection";
import { DATABASE_KINDS, openEmptyDatabase } from "./databases";
import type { TestDatabase } from "./databases";
import { FailingRollbackPlugin } from "./failing-rollback";

const NOW = 1_764_000_000_000;

const FIRST_GROUP_ID = "0190a5c0-0000-7000-8000-000000000001";
const SECOND_GROUP_ID = "0190a5c0-0000-7000-8000-000000000002";

/**
 * Longest wait for a write started during a read transaction: PostgreSQL commits it at once, SQLite runs it after.
 */
const CONCURRENT_WRITE_WAIT_MS = 500;

class WorkError extends Error {}

const LOG_ENTRY: LogEntry = {
  entity: "group",
  entityId: FIRST_GROUP_ID,
  op: "upsert",
  actorUserId: null,
  summary: "{}",
  createdAt: NOW,
};

async function insertGroup(trx: Transaction<Database>, id: string): Promise<void> {
  await trx
    .insertInto("groups")
    .values({
      id,
      title: "Trip",
      currency: "EUR",
      join_token: id,
      created_at: NOW,
    })
    .execute();
}

async function countGroups(executor: Executor): Promise<number> {
  const rows = await executor.selectFrom("groups").select("id").execute();

  return rows.length;
}

describe.each(DATABASE_KINDS)("writeTransaction on %s", (kind) => {
  let database: TestDatabase;

  async function readGroupIds(): Promise<string[]> {
    const rows = await database.db.selectFrom("groups").select("id").orderBy("id").execute();

    return rows.map((row) => row.id);
  }

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
  });

  beforeEach(async () => {
    await database.db.deleteFrom("groups").execute();
  });

  afterAll(async () => {
    await database.destroy();
  });

  test("commits every write when the work resolves, and returns its result", async () => {
    const result = await writeTransaction(database.db, async (trx) => {
      await insertGroup(trx, FIRST_GROUP_ID);
      await insertGroup(trx, SECOND_GROUP_ID);

      return "done";
    });

    expect(result).toBe("done");
    expect(await readGroupIds()).toEqual([FIRST_GROUP_ID, SECOND_GROUP_ID]);
  });

  test("rolls back every write when the work throws, and rethrows its error", async () => {
    const error = new WorkError("The work fails after its writes.");
    const failure = await rejectionOf(
      writeTransaction(database.db, async (trx) => {
        await insertGroup(trx, FIRST_GROUP_ID);
        await insertGroup(trx, SECOND_GROUP_ID);

        throw error;
      }),
    );

    expect(failure).toBe(error);
    expect(await readGroupIds()).toEqual([]);
  });

  test("rolls back every write when a query of the work fails", async () => {
    const failure = await rejectionOf(
      writeTransaction(database.db, async (trx) => {
        await insertGroup(trx, FIRST_GROUP_ID);
        await insertGroup(trx, FIRST_GROUP_ID);
      }),
    );

    expect(String(failure)).toMatch(/constraint/i);
    expect(await readGroupIds()).toEqual([]);
  });
});

describe.each(DATABASE_KINDS)("inSavepoint on %s", (kind) => {
  let database: TestDatabase;

  async function readGroupIds(): Promise<string[]> {
    const rows = await database.db.selectFrom("groups").select("id").orderBy("id").execute();

    return rows.map((row) => row.id);
  }

  async function readSeqs(): Promise<number[]> {
    const rows = await database.db
      .selectFrom("change_log")
      .select("seq")
      .where("group_id", "=", FIRST_GROUP_ID)
      .orderBy("seq")
      .execute();

    return rows.map((row) => row.seq);
  }

  async function readCounter(): Promise<number> {
    const group = await database.db
      .selectFrom("groups")
      .select("change_seq")
      .where("id", "=", FIRST_GROUP_ID)
      .executeTakeFirstOrThrow();

    return group.change_seq;
  }

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
  });

  beforeEach(async () => {
    await database.db.deleteFrom("change_log").execute();
    await database.db.deleteFrom("groups").execute();
  });

  afterAll(async () => {
    await database.destroy();
  });

  test("keeps the writes of a part that resolves, and returns its result", async () => {
    const result = await writeTransaction(database.db, async (trx) => {
      return await inSavepoint(trx, async () => {
        await insertGroup(trx, FIRST_GROUP_ID);

        return "kept";
      });
    });

    expect(result).toBe("kept");
    expect(await readGroupIds()).toEqual([FIRST_GROUP_ID]);
  });

  test("undoes the writes of a part that throws, rethrows its error, and lets the transaction go on", async () => {
    const error = new WorkError("The part fails after its write.");
    const failure = await writeTransaction(database.db, async (trx) => {
      const partFailure = await rejectionOf(
        inSavepoint(trx, async () => {
          await insertGroup(trx, FIRST_GROUP_ID);

          throw error;
        }),
      );

      await insertGroup(trx, SECOND_GROUP_ID);

      return partFailure;
    });

    expect(failure).toBe(error);
    expect(await readGroupIds()).toEqual([SECOND_GROUP_ID]);
  });

  test("lets the transaction go on after a query of the part fails", async () => {
    await writeTransaction(database.db, async (trx) => {
      await insertGroup(trx, FIRST_GROUP_ID);
      await rejectionOf(inSavepoint(trx, () => insertGroup(trx, FIRST_GROUP_ID)));
      await insertGroup(trx, SECOND_GROUP_ID);
    });

    expect(await readGroupIds()).toEqual([FIRST_GROUP_ID, SECOND_GROUP_ID]);
  });

  test("takes back the log number of a part that fails after taking it, so the next number leaves no gap", async () => {
    await writeTransaction(database.db, (trx) => insertGroup(trx, FIRST_GROUP_ID));

    const seqs = await writeTransaction(database.db, async (trx) => {
      const first = await appendLogEntry(trx, FIRST_GROUP_ID, LOG_ENTRY);

      await rejectionOf(
        inSavepoint(trx, async () => {
          await appendLogEntry(trx, FIRST_GROUP_ID, LOG_ENTRY);

          throw new WorkError("The part fails after its log row.");
        }),
      );

      const second = await appendLogEntry(trx, FIRST_GROUP_ID, LOG_ENTRY);

      return [first.seq, second.seq];
    });

    expect(seqs).toEqual([1, 2]);
    expect(await readSeqs()).toEqual([1, 2]);
    expect(await readCounter()).toBe(2);
  });

  test("fails as lost, with the error of the part as the cause, when its savepoint cannot be rolled back", async () => {
    const error = new WorkError("The part fails before its savepoint is lost.");
    const logs = captureLogs("error");

    try {
      const failure = await rejectionOf(
        writeTransaction(database.db, (trx) =>
          inSavepoint(trx.withPlugin(new FailingRollbackPlugin()), async () => {
            await insertGroup(trx, FIRST_GROUP_ID);

            throw error;
          }),
        ),
      );

      expect(failure).toBeInstanceOf(LostSavepointError);
      expect(failure).toMatchObject({ cause: error });
      expect(logs.lines.join("\n")).toContain("could not be rolled back");
    } finally {
      stopCapturingLogs();
    }

    expect(await readGroupIds()).toEqual([]);
  });

  test("runs one savepoint after another in the same transaction", async () => {
    await writeTransaction(database.db, async (trx) => {
      await inSavepoint(trx, () => insertGroup(trx, FIRST_GROUP_ID));
      await rejectionOf(
        inSavepoint(trx, async () => {
          throw new WorkError("The second part fails.");
        }),
      );
      await inSavepoint(trx, () => insertGroup(trx, SECOND_GROUP_ID));
    });

    expect(await readGroupIds()).toEqual([FIRST_GROUP_ID, SECOND_GROUP_ID]);
  });
});

describe.each(DATABASE_KINDS)("readTransaction on %s", (kind) => {
  let database: TestDatabase;

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
  });

  afterAll(async () => {
    await database.destroy();
  });

  test("keeps the state of its first read while another transaction writes", async () => {
    await writeTransaction(database.db, (trx) => insertGroup(trx, FIRST_GROUP_ID));

    let write: Promise<void> = Promise.resolve();
    const seen = await readTransaction(database.db, async (trx) => {
      const before = await countGroups(trx);

      write = writeTransaction(database.db, (writer) => insertGroup(writer, SECOND_GROUP_ID));

      const committedMeanwhile = await Promise.race([
        write.then(() => true),
        Bun.sleep(CONCURRENT_WRITE_WAIT_MS).then(() => false),
      ]);

      return {
        before,
        after: await countGroups(trx),
        committedMeanwhile,
      };
    });

    await write;

    expect(seen).toEqual({
      before: 1,
      after: 1,
      committedMeanwhile: kind === "postgres",
    });
    expect(await countGroups(database.db)).toBe(2);
  });
});
