import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { sql } from "kysely";
import type { Selectable } from "kysely";
import { migrateToLatest } from "../../src/db/migrator";
import type { Database } from "../../src/db/schema";
import { writeTransaction } from "../../src/db/transaction";
import { appendLogEntry, lockGroup } from "../../src/repositories/change-log";
import type { LogEntry, WrittenLogEntry } from "../../src/repositories/change-log";
import { rejectionOf } from "../rejection";
import { DATABASE_KINDS, openEmptyDatabase } from "./databases";
import type { TestDatabase } from "./databases";

const NOW = 1_764_000_000_000;

const GROUP_ID = "0190a5c0-0000-7000-8000-000000000001";
const UNKNOWN_GROUP_ID = "0190a5c0-0000-7000-8000-000000000009";
const EXPENSE_ID = "0190a5c0-0000-7000-8000-000000000101";
const ACTOR_ID = "0190a5c0-0000-7000-8000-000000000201";

const WRITER_COUNT = 20;

/** Time a writer keeps its transaction open after its write, so that the other writers queue on the lock. */
const HOLD_MS = 5;

const ENTRY: LogEntry = {
  entity: "expense",
  entityId: EXPENSE_ID,
  op: "upsert",
  actorUserId: ACTOR_ID,
  summary: '{"title":"Dinner","amount":3000}',
  createdAt: NOW,
};

class RollbackError extends Error {}

function contiguous(count: number): number[] {
  return Array.from({ length: count }, (_, index) => index + 1);
}

describe.each(DATABASE_KINDS)("change log on %s", (kind) => {
  let database: TestDatabase;

  async function readRows(): Promise<Selectable<Database["change_log"]>[]> {
    return await database.db
      .selectFrom("change_log")
      .selectAll()
      .where("group_id", "=", GROUP_ID)
      .orderBy("seq")
      .execute();
  }

  async function readSeqs(): Promise<number[]> {
    const rows = await readRows();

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

  /** Writes one log row in a write transaction of its own, holding it open so that the other writers queue. */
  async function write(): Promise<WrittenLogEntry> {
    return await writeTransaction(database.db, async (trx) => {
      await lockGroup(trx, GROUP_ID);
      const written = await appendLogEntry(trx, GROUP_ID, ENTRY);
      await Bun.sleep(HOLD_MS);

      return written;
    });
  }

  /** Takes a number, then rolls the whole write back. */
  async function writeThenRollBack(): Promise<void> {
    const failure = await rejectionOf(
      writeTransaction(database.db, async (trx) => {
        await lockGroup(trx, GROUP_ID);
        await appendLogEntry(trx, GROUP_ID, ENTRY);
        throw new RollbackError("The writer rolls back on purpose.");
      }),
    );

    expect(failure).toBeInstanceOf(RollbackError);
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
      .values({
        id: GROUP_ID,
        title: "Trip",
        currency: "EUR",
        join_token: GROUP_ID,
        created_at: NOW,
      })
      .execute();
  });

  afterAll(async () => {
    await database.destroy();
  });

  test("20 concurrent writers get contiguous numbers", async () => {
    const written = await Promise.all(Array.from({ length: WRITER_COUNT }, () => write()));

    expect(written.map((entry) => entry.seq).toSorted((left, right) => left - right)).toEqual(contiguous(WRITER_COUNT));
    expect(await readSeqs()).toEqual(contiguous(WRITER_COUNT));
    expect(await readCounter()).toBe(WRITER_COUNT);
  });

  test("a writer that rolls back leaves no gap and the next writer gets its number", async () => {
    await write();
    await writeThenRollBack();

    const next = await write();

    expect(next.seq).toBe(2);
    expect(await readSeqs()).toEqual(contiguous(2));
    expect(await readCounter()).toBe(2);
  });

  test("a savepoint rolled back takes its number back", async () => {
    const written = await writeTransaction(database.db, async (trx) => {
      await lockGroup(trx, GROUP_ID);
      await sql`savepoint mutation`.execute(trx);
      await appendLogEntry(trx, GROUP_ID, ENTRY);
      await sql`rollback to savepoint mutation`.execute(trx);
      await sql`release savepoint mutation`.execute(trx);

      return await appendLogEntry(trx, GROUP_ID, ENTRY);
    });

    expect(written.seq).toBe(1);
    expect(await readSeqs()).toEqual([1]);
  });

  test("taking the lock alone leaves the counter unchanged and writes no row", async () => {
    await write();
    await writeTransaction(database.db, (trx) => lockGroup(trx, GROUP_ID));

    expect(await readCounter()).toBe(1);
    expect(await readSeqs()).toEqual([1]);
  });

  test("two rows written by one transaction get consecutive numbers", async () => {
    const written = await writeTransaction(database.db, async (trx) => {
      await lockGroup(trx, GROUP_ID);
      const first = await appendLogEntry(trx, GROUP_ID, ENTRY);
      const second = await appendLogEntry(trx, GROUP_ID, {
        ...ENTRY,
        op: "delete",
      });

      return [first, second];
    });

    expect(written.map((entry) => entry.seq)).toEqual([1, 2]);
    expect(await readCounter()).toBe(2);
  });

  test("each row gets a distinct entry id, and the returned number and id are those of the stored row", async () => {
    const written = await Promise.all([write(), write(), write()]);
    const rows = await readRows();

    expect(new Set(rows.map((row) => row.entry_id)).size).toBe(rows.length);
    expect(
      rows.map((row) => ({
        seq: row.seq,
        entryId: row.entry_id,
      })),
    ).toEqual(written.toSorted((left, right) => left.seq - right.seq));
  });

  test("the row holds the content given by the caller", async () => {
    await write();

    const [row] = await readRows();

    expect(row).toMatchObject({
      group_id: GROUP_ID,
      entity: ENTRY.entity,
      entity_id: ENTRY.entityId,
      op: ENTRY.op,
      actor_user_id: ENTRY.actorUserId,
      summary: ENTRY.summary,
      created_at: ENTRY.createdAt,
    });
  });

  test("a row written by a job has no actor", async () => {
    await writeTransaction(database.db, async (trx) => {
      await lockGroup(trx, GROUP_ID);
      await appendLogEntry(trx, GROUP_ID, {
        ...ENTRY,
        actorUserId: null,
      });
    });

    const [row] = await readRows();

    expect(row?.actor_user_id).toBeNull();
  });

  test("an unknown group is refused by the lock and by the counter", async () => {
    const lockFailure = await rejectionOf(writeTransaction(database.db, (trx) => lockGroup(trx, UNKNOWN_GROUP_ID)));
    const appendFailure = await rejectionOf(
      writeTransaction(database.db, (trx) => appendLogEntry(trx, UNKNOWN_GROUP_ID, ENTRY)),
    );

    expect(lockFailure).toEqual(new Error(`The group ${UNKNOWN_GROUP_ID} does not exist.`));
    expect(appendFailure).toEqual(new Error(`The group ${UNKNOWN_GROUP_ID} does not exist.`));
    expect(await database.db.selectFrom("change_log").select("seq").execute()).toEqual([]);
  });
});
