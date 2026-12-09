import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { migrateToLatest } from "../../src/db/migrator";
import { writeTransaction } from "../../src/db/transaction";
import { appendLogEntry, lockGroup } from "../../src/repositories/change-log";
import type { LogEntry } from "../../src/repositories/change-log";
import { rejectionOf } from "../rejection";
import { DATABASE_KINDS, openEmptyDatabase } from "./databases";
import type { TestDatabase } from "./databases";

const NOW = 1_764_000_000_000;

const GROUP_ID = "0190a5c0-0000-7000-8000-000000000001";

const WRITER_COUNT = 20;

/** Time a writer keeps its transaction open after its write, so that the other writers queue on the lock. */
const HOLD_MS = 5;

const PROCESS_COUNT = 4;

/** Delay given to the child processes to start before they all write at once. */
const PROCESS_START_DELAY_MS = 1000;

const ENTRY: LogEntry = {
  entity: "expense",
  entityId: "0190a5c0-0000-7000-8000-000000000101",
  op: "upsert",
  actorUserId: null,
  summary: '{"title":"Dinner","amount":3000}',
  createdAt: NOW,
};

function contiguous(count: number): number[] {
  return Array.from({ length: count }, (_, index) => index + 1);
}

describe.each(DATABASE_KINDS)("change log journal on %s", (kind) => {
  let database: TestDatabase;

  async function readSeqs(): Promise<number[]> {
    const rows = await database.db
      .selectFrom("change_log")
      .select("seq")
      .where("group_id", "=", GROUP_ID)
      .orderBy("seq")
      .execute();

    return rows.map((row) => row.seq);
  }

  /** Writes one log row in a write transaction of its own, holding it open so that the other writers queue. */
  async function write(): Promise<void> {
    await writeTransaction(database.db, async (trx) => {
      await lockGroup(trx, GROUP_ID);
      await appendLogEntry(trx, GROUP_ID, ENTRY);
      await Bun.sleep(HOLD_MS);
    });
  }

  /** Reads the log over and over until the writers are done, as a client pulling the log would. */
  async function pollLog(done: () => boolean, observed: number[][]): Promise<void> {
    if (done()) {
      return;
    }

    observed.push(await readSeqs());
    await Bun.sleep(1);

    return pollLog(done, observed);
  }

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
  });

  beforeEach(async () => {
    await database.db.deleteFrom("change_log").execute();
    await database.db.deleteFrom("groups").execute();
    await database.db
      .insertInto("groups")
      .values({ id: GROUP_ID, title: "Trip", currency: "EUR", join_token: GROUP_ID, created_at: NOW })
      .execute();
  });

  afterAll(async () => {
    await database.destroy();
  });

  test("a reader polling during the writes never sees a gap", async () => {
    let finished = false;
    const observed: number[][] = [];
    const writers = Promise.all(Array.from({ length: WRITER_COUNT }, () => write())).finally(() => {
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
    await writeTransaction(database.db, async (trx) => {
      await lockGroup(trx, GROUP_ID);
      await appendLogEntry(trx, GROUP_ID, ENTRY);
    });

    const duplicate = database.db
      .insertInto("change_log")
      .values({
        group_id: GROUP_ID,
        seq: 1,
        entry_id: crypto.randomUUID(),
        entity: ENTRY.entity,
        entity_id: ENTRY.entityId,
        op: ENTRY.op,
        actor_user_id: null,
        summary: ENTRY.summary,
        created_at: NOW,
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
