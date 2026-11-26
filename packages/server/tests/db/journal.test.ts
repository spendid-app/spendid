import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { rejectionOf } from "../rejection";
import { appendLogEntry, applyBatch } from "./example-schema";
import type { ExampleMutationResult, ExampleSchema } from "./example-schema";
import { DATABASE_KINDS, migrateExampleSchema, openEmptyDatabase } from "./databases";
import type { TestDatabase } from "./databases";

const GROUP_ID = "0190a5c0-0000-7000-8000-000000000001";

const BATCH = [
  "0190a5c0-0000-7000-8000-000000000101",
  "0190a5c0-0000-7000-8000-000000000102",
  "0190a5c0-0000-7000-8000-000000000103",
];

const WRITER_COUNT = 20;

/** Time a writer keeps its transaction open after its write, so that the other writers queue on the lock. */
const HOLD_MS = 5;

const ROLLBACK_EVERY = 4;

const PROCESS_COUNT = 4;

/** Delay given to the child processes to start before they all write at once. */
const PROCESS_START_DELAY_MS = 1000;

class RollbackError extends Error {}

function contiguous(count: number): number[] {
  return Array.from({ length: count }, (_, index) => index + 1);
}

describe.each(DATABASE_KINDS)("log counter on %s", (kind) => {
  let database: TestDatabase<ExampleSchema>;

  async function readSeqs(): Promise<number[]> {
    const rows = await database.db
      .selectFrom("change_log")
      .select("seq")
      .where("group_id", "=", GROUP_ID)
      .orderBy("seq")
      .execute();

    return rows.map((row) => row.seq);
  }

  async function readCounter(): Promise<number> {
    const group = await database.db
      .selectFrom("groups")
      .select("change_seq")
      .where("id", "=", GROUP_ID)
      .executeTakeFirstOrThrow();

    return group.change_seq;
  }

  /** Returns the number taken, even when the transaction rolled back. */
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

  /** Sends a batch in a transaction of its own, which stays open after the batch so that a parallel copy queues. */
  function sendBatch(mutationIds: readonly string[]): Promise<ExampleMutationResult[]> {
    return database.db.transaction().execute(async (trx) => {
      const results = await applyBatch(trx, GROUP_ID, mutationIds);
      await Bun.sleep(HOLD_MS);

      return results;
    });
  }

  beforeAll(async () => {
    database = await openEmptyDatabase<ExampleSchema>(kind);
    await migrateExampleSchema(database.db);
  });

  beforeEach(async () => {
    await database.db.deleteFrom("applied_mutations").execute();
    await database.db.deleteFrom("change_log").execute();
    await database.db.deleteFrom("groups").execute();
    await database.db.insertInto("groups").values({ id: GROUP_ID }).execute();
  });

  afterAll(async () => {
    await database.destroy();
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

  /** Reads the log over and over until the writers are done, as a client pulling the log would. */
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

  test("the same batch sent twice in parallel applies once, then replays", async () => {
    const outcomes = await Promise.all([sendBatch(BATCH), sendBatch(BATCH)]);
    const applied = outcomes.filter((results) => results.every((result) => !result.replayed));
    const replayed = outcomes.filter((results) => results.every((result) => result.replayed));

    expect(applied).toHaveLength(1);
    expect(replayed).toHaveLength(1);
    expect(applied[0]?.map((result) => result.mutationId)).toEqual(BATCH);
    expect(applied[0]?.map((result) => result.seq)).toEqual(contiguous(BATCH.length));
    expect(replayed[0]?.map((result) => result.mutationId)).toEqual(BATCH);
    expect(replayed[0]?.map((result) => result.seq)).toEqual(contiguous(BATCH.length));
    expect(await readSeqs()).toEqual(contiguous(BATCH.length));
    expect(await readCounter()).toBe(BATCH.length);
  });

  test("a replayed mutation in a batch consumes no number", async () => {
    await sendBatch(BATCH.slice(0, 1));

    const results = await sendBatch(BATCH);

    expect(results.map((result) => result.replayed)).toEqual([true, false, false]);
    expect(results.map((result) => result.seq)).toEqual(contiguous(BATCH.length));
    expect(await readSeqs()).toEqual(contiguous(BATCH.length));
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

    expect(await rejectionOf(duplicate)).toBeInstanceOf(Error);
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
