import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { appendLogEntry } from "./example-schema";
import { DATABASE_KINDS, migrateToLatest, openEmptyDatabase } from "./databases";
import type { TestDatabase } from "./databases";

/** Group every writer of a test writes to. */
const GROUP_ID = "0190a5c0-0000-7000-8000-000000000001";

/** Number of concurrent writers on the group. */
const WRITER_COUNT = 20;

/** Time a writer keeps its transaction open after its write, so that the other writers queue on the lock. */
const HOLD_MS = 5;

/** One writer in this many rolls back after taking its number. */
const ROLLBACK_EVERY = 4;

/** Number of processes writing to the same SQLite file, each running its share of the writers. */
const PROCESS_COUNT = 4;

/** Delay given to the child processes to start before they all write at once. */
const PROCESS_START_DELAY_MS = 1000;

/** Error thrown on purpose by the writers that roll back. */
class RollbackError extends Error {}

/**
 * Returns the numbers 1 to `count`.
 *
 * @param count - Last number.
 * @returns The contiguous sequence.
 */
function contiguous(count: number): number[] {
  return Array.from({ length: count }, (_, index) => index + 1);
}

describe.each(DATABASE_KINDS)("log counter on %s", (kind) => {
  let database: TestDatabase;

  /**
   * Reads the numbers of the log entries of the group, in order.
   *
   * @returns The numbers.
   */
  async function readSeqs(): Promise<number[]> {
    const rows = await database.db
      .selectFrom("change_log")
      .select("seq")
      .where("group_id", "=", GROUP_ID)
      .orderBy("seq")
      .execute();

    return rows.map((row) => row.seq);
  }

  /**
   * Reads the counter of the group.
   *
   * @returns The value of `change_seq`.
   */
  async function readCounter(): Promise<number> {
    const group = await database.db
      .selectFrom("groups")
      .select("change_seq")
      .where("id", "=", GROUP_ID)
      .executeTakeFirstOrThrow();

    return group.change_seq;
  }

  /**
   * Writes one log entry in its own transaction, holding the lock a little before committing.
   *
   * @param rollback - Whether the transaction rolls back after taking its number.
   * @returns The number taken, even when the transaction rolled back.
   */
  async function write(rollback: boolean): Promise<number> {
    let seq = 0;

    try {
      await database.db.transaction().execute(async (trx) => {
        seq = await appendLogEntry(trx, GROUP_ID);
        await Bun.sleep(HOLD_MS);

        if (rollback) {
          throw new RollbackError("The writer rolls back on purpose.");
        }
      });
    } catch (error) {
      if (!(error instanceof RollbackError)) {
        throw error;
      }
    }

    return seq;
  }

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database.db);
  });

  beforeEach(async () => {
    await database.db.deleteFrom("change_log").execute();
    await database.db.deleteFrom("groups").execute();
    await database.db.insertInto("groups").values({ id: GROUP_ID }).execute();
  });

  afterAll(async () => {
    await database.db.destroy();
  });

  test("20 concurrent writers get contiguous numbers", async () => {
    const taken = await Promise.all(Array.from({ length: WRITER_COUNT }, () => write(false)));

    expect(taken.toSorted((left, right) => left - right)).toEqual(contiguous(WRITER_COUNT));
    expect(await readSeqs()).toEqual(contiguous(WRITER_COUNT));
    expect(await readCounter()).toBe(WRITER_COUNT);
  });

  test("a rolled back writer leaves no gap", async () => {
    await Promise.all(Array.from({ length: WRITER_COUNT }, (_, index) => write(index % ROLLBACK_EVERY === 0)));

    const committed = WRITER_COUNT - Math.ceil(WRITER_COUNT / ROLLBACK_EVERY);

    expect(await readSeqs()).toEqual(contiguous(committed));
    expect(await readCounter()).toBe(committed);
  });

  /**
   * Reads the log over and over until the writers are done, as a client pulling the log would.
   *
   * @param done - Tells whether the writers are done.
   * @param observed - Receives every read, in order.
   */
  async function pollLog(done: () => boolean, observed: number[][]): Promise<void> {
    if (done()) {
      return;
    }

    observed.push(await readSeqs());
    await Bun.sleep(1);

    return pollLog(done, observed);
  }

  test("a reader polling during the writes never sees a gap", async () => {
    let finished = false;
    const observed: number[][] = [];
    const writers = Promise.all(Array.from({ length: WRITER_COUNT }, () => write(false))).finally(() => {
      finished = true;
    });

    await pollLog(() => finished, observed);
    await writers;

    // SQLite runs every query on one connection, in order: the first read waits until the queued writes are done.
    expect(observed.length).toBeGreaterThan(kind === "postgres" ? 1 : 0);

    for (const seqs of observed) {
      expect(seqs).toEqual(contiguous(seqs.length));
    }

    expect(await readSeqs()).toEqual(contiguous(WRITER_COUNT));
  });

  test("a duplicate number is refused by the primary key", async () => {
    await database.db.transaction().execute((trx) => appendLogEntry(trx, GROUP_ID));

    const duplicate = database.db
      .insertInto("change_log")
      .values({
        group_id: GROUP_ID,
        seq: 1,
        created_at: Date.now(),
      })
      .execute();

    await expect(duplicate).rejects.toThrow();
  });

  if (kind === "sqlite") {
    test("writers in several processes on the same file get contiguous numbers", async () => {
      const startAt = Date.now() + PROCESS_START_DELAY_MS;
      const children = Array.from({ length: PROCESS_COUNT }, () =>
        Bun.spawn(
          [
            process.execPath,
            join(import.meta.dir, "sqlite-writer.ts"),
            database.url,
            GROUP_ID,
            String(WRITER_COUNT / PROCESS_COUNT),
            String(startAt),
          ],
          { stderr: "pipe" },
        ),
      );
      const exitCodes = await Promise.all(children.map((child) => child.exited));
      const errors = await Promise.all(children.map((child) => new Response(child.stderr).text()));

      expect(errors.join("")).toBe("");
      expect(exitCodes).toEqual(Array.from({ length: PROCESS_COUNT }, () => 0));
      expect(await readSeqs()).toEqual(contiguous(WRITER_COUNT));
    });
  }
});
