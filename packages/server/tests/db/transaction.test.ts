import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import type { Transaction } from "kysely";
import { migrateToLatest } from "../../src/db/migrator";
import type { Database } from "../../src/db/schema";
import { writeTransaction } from "../../src/db/transaction";
import { rejectionOf } from "../rejection";
import { DATABASE_KINDS, openEmptyDatabase } from "./databases";
import type { TestDatabase } from "./databases";

const NOW = 1_764_000_000_000;

const FIRST_GROUP_ID = "0190a5c0-0000-7000-8000-000000000001";
const SECOND_GROUP_ID = "0190a5c0-0000-7000-8000-000000000002";

class WorkError extends Error {}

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
