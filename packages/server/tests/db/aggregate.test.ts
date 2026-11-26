import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { computeBalances, fromMinorUnits } from "@spendid/core";
import type { ExpenseEntry } from "@spendid/core";
import { sql } from "kysely";
import type { Kysely } from "kysely";
import { aggregateAsText, parseAggregate } from "../../src/db/dialect/aggregate";
import { DATABASE_KINDS, openEmptyDatabase } from "./databases";
import type { TestDatabase } from "./databases";

const PAYER = "0190a5c0-0000-7000-8000-000000000001";
const DEBTOR = "0190a5c0-0000-7000-8000-000000000002";
const LATE_PAYER = "0190a5c0-0000-7000-8000-000000000003";

const CURRENCY = "EUR";

/** The largest amount of one expense. */
const MAX_AMOUNT_MINOR = 10 ** 12;

/** The most expenses a group holds: 9,009 of the largest amount sum to 9,009 x 10^12, beyond 2^53. */
const BIG_EXPENSE_COUNT = 9009;

/** Rows per insert, under the limit of bound parameters of both engines. */
const INSERT_CHUNK_SIZE = 1000;

type AmountRole = "paid" | "owed";

type AmountRow = {
  expense_id: string;
  participant_id: string;
  role: AmountRole;
  amount: number;
};

type AmountsSchema = {
  expense_amounts: AmountRow;
};

function expenseId(index: number): string {
  return `expense-${index}`;
}

function money(amount: number): ExpenseEntry["total"] {
  return fromMinorUnits(amount, CURRENCY);
}

/** The expenses as `computeBalances` reads them: the big ones, then one of 1 unit that makes the totals odd. */
function buildEntries(): ExpenseEntry[] {
  const big: ExpenseEntry = {
    type: "expense",
    total: money(MAX_AMOUNT_MINOR),
    payers: [
      {
        participantId: PAYER,
        amount: money(MAX_AMOUNT_MINOR),
      },
    ],
    shares: [
      {
        participantId: DEBTOR,
        share: money(MAX_AMOUNT_MINOR),
      },
    ],
  };
  const odd: ExpenseEntry = {
    type: "expense",
    total: money(1),
    payers: [
      {
        participantId: LATE_PAYER,
        amount: money(1),
      },
    ],
    shares: [
      {
        participantId: PAYER,
        share: money(1),
      },
    ],
  };

  return [...Array.from({ length: BIG_EXPENSE_COUNT }, () => big), odd];
}

function toRows(entries: readonly ExpenseEntry[]): AmountRow[] {
  return entries.flatMap((entry, index) => [
    ...entry.payers.map(({ participantId, amount }): AmountRow => ({
      expense_id: expenseId(index),
      participant_id: participantId,
      role: "paid",
      amount: amount.amount,
    })),
    ...entry.shares.map(({ participantId, share }): AmountRow => ({
      expense_id: expenseId(index),
      participant_id: participantId,
      role: "owed",
      amount: share.amount,
    })),
  ]);
}

async function insertInChunks(db: Kysely<AmountsSchema>, rows: readonly AmountRow[]): Promise<void> {
  const chunkCount = Math.ceil(rows.length / INSERT_CHUNK_SIZE);
  const inserts = Array.from({ length: chunkCount }, (_, chunk) =>
    db
      .insertInto("expense_amounts")
      .values(rows.slice(chunk * INSERT_CHUNK_SIZE, (chunk + 1) * INSERT_CHUNK_SIZE))
      .execute(),
  );

  await Promise.all(inserts);
}

describe.each(DATABASE_KINDS)("aggregates on %s", (kind) => {
  let database: TestDatabase;
  let db: Kysely<AmountsSchema>;

  async function readBalances(): Promise<Map<string, bigint>> {
    const rows = await db
      .selectFrom("expense_amounts")
      .select([
        "participant_id",
        aggregateAsText(sql`sum(case when role = 'paid' then amount else -amount end)`).as("balance"),
      ])
      .groupBy("participant_id")
      .execute();

    return new Map(rows.map((row) => [row.participant_id, parseAggregate(row.balance)]));
  }

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    db = database.db.withTables<AmountsSchema>();

    await db.schema
      .createTable("expense_amounts")
      .addColumn("expense_id", "text", (column) => column.notNull())
      .addColumn("participant_id", "text", (column) => column.notNull())
      .addColumn("role", "text", (column) => column.notNull())
      .addColumn("amount", "bigint", (column) => column.notNull())
      .execute();
  });

  afterAll(async () => {
    await database.destroy();
  });

  test("is zero, not null, when there is no row", async () => {
    const row = await db
      .selectFrom("expense_amounts")
      .select(aggregateAsText(sql`sum(amount)`).as("total"))
      .executeTakeFirstOrThrow();

    expect(parseAggregate(row.total)).toBe(0n);
  });

  test("equals computeBalances beyond 2^53, with an odd total", async () => {
    const entries = buildEntries();

    await insertInChunks(db, toRows(entries));

    const expected = new Map(
      computeBalances(entries, CURRENCY).map(({ participantId, amount }) => [participantId, amount]),
    );
    const total = await db
      .selectFrom("expense_amounts")
      .select(aggregateAsText(sql`sum(amount)`).as("total"))
      .where("role", "=", "paid")
      .executeTakeFirstOrThrow();

    expect(expected.get(PAYER)).toBe(9_008_999_999_999_999n);
    expect(await readBalances()).toEqual(expected);
    expect(parseAggregate(total.total)).toBe(9_009_000_000_000_001n);
  });
});

describe("parseAggregate", () => {
  test("reads an exact integer, signed, beyond 2^53", () => {
    expect(parseAggregate("0")).toBe(0n);
    expect(parseAggregate("9009000000000001")).toBe(9_009_000_000_000_001n);
    expect(parseAggregate("-9009000000000001")).toBe(-9_009_000_000_000_001n);
  });

  test("refuses a text that is not a decimal integer", () => {
    for (const text of ["", " ", "1.0", "1e3", "0x10", "9 9", "+1", "NaN"]) {
      expect(() => parseAggregate(text)).toThrow(TypeError);
    }
  });
});
