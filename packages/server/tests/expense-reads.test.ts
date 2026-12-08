import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { migrateToLatest } from "../src/db/migrator";
import { readExpenses } from "../src/repositories/expense-reads";
import { DATABASE_KINDS, openEmptyDatabase } from "./db/databases";
import type { TestDatabase } from "./db/databases";
import { insertBareGroup, insertExpenseRow, insertParticipantRow } from "./group-rows";
import { fixedIdSequence } from "./ids";

/** More identifiers than one statement binds on PostgreSQL (65,535) and on a stock SQLite (32,766). */
const IDENTIFIERS_BEYOND_ONE_STATEMENT = 70_000;

const nextId = fixedIdSequence();

describe.each(DATABASE_KINDS)("reads of expenses on %s", (kind) => {
  let database: TestDatabase;

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
  });

  afterAll(async () => {
    await database.destroy();
  });

  test("reads more expenses than one statement binds identifiers, with their payers and shares", async () => {
    const groupId = nextId();
    const payerId = nextId();
    const [first, last] = [nextId(), nextId()];

    await insertBareGroup(database.db, groupId);
    await insertParticipantRow(database.db, groupId, {
      id: payerId,
      name: "Alice",
    });
    await insertExpenseRow(database.db, groupId, {
      id: first,
      payerId,
    });
    await insertExpenseRow(database.db, groupId, {
      id: last,
      payerId,
    });

    const missing = Array.from({ length: IDENTIFIERS_BEYOND_ONE_STATEMENT }, nextId);
    const expenses = await readExpenses(database.db, groupId, [first, ...missing, last]);

    expect([...expenses.keys()].toSorted()).toEqual([first, last]);
    expect([...expenses.values()].map((expense) => [expense.payers.length, expense.shares.length])).toEqual([
      [1, 1],
      [1, 1],
    ]);
  });
});
