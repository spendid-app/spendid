import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { computeBalances, computeSettlementPlan, computeShares, fromMinorUnits } from "@spendid/core";
import type { ExpenseEntry, ParticipantBalance, Transfer } from "@spendid/core";
import { settlementDocuments } from "@spendid/fixtures";
import type { SettlementCase } from "@spendid/fixtures";
import { EXPENSE_TYPES, MAX_AMOUNT_MINOR } from "@spendid/shared";
import type { ExpenseType } from "@spendid/shared";
import type { Insertable, Kysely } from "kysely";
import { migrateToLatest } from "../../src/db/migrator";
import type { Database } from "../../src/db/schema";
import { writeTransaction } from "../../src/db/transaction";
import type { Balances } from "../../src/models/balances";
import { readGroupBalances } from "../../src/services/expenses/balances";
import { deleteExpensesDeletedBefore } from "../../src/repositories/expense-writes";
import { deleteExpense, evenExpense, upsertExpense } from "../support/expense-mutations";
import { FIXTURE_NOW, insertBareGroup, insertParticipantRow } from "../support/group-rows";
import { fixedIdSequence } from "../support/ids";
import { DATABASE_KINDS, openEmptyDatabase } from "./databases";
import type { TestDatabase } from "./databases";

/** Rows of the expenses of a test, written in bulk. */
type ExpenseRows = {
  readonly expenses: Insertable<Database["expenses"]>[];
  readonly payers: Insertable<Database["expense_payers"]>[];
  readonly shares: Insertable<Database["expense_shares"]>[];
};

const file = settlementDocuments();

/** Expenses whose balances exceed 2^53 once summed: 9,009 × 10^12 minor units. */
const HEAVY_EXPENSE_COUNT = 9009;

/** Odd total, so that a balance read as a floating-point number would lose its last unit. */
const ODD_TOTAL = MAX_AMOUNT_MINOR - 1;

/** Rows per insert, below the bound parameters that both databases accept in one statement. */
const ROWS_PER_INSERT = 1000;

/** Writing ten thousand expenses on each database takes a few seconds. */
const HEAVY_TEST_TIMEOUT_MS = 60_000;

const nextId = fixedIdSequence();

function chunked<Row>(rows: readonly Row[]): Row[][] {
  return Array.from({ length: Math.ceil(rows.length / ROWS_PER_INSERT) }, (_unused, index) =>
    rows.slice(index * ROWS_PER_INSERT, (index + 1) * ROWS_PER_INSERT),
  );
}

async function insertChunks<Row>(rows: readonly Row[], insert: (chunk: Row[]) => Promise<unknown>): Promise<void> {
  await chunked(rows).reduce<Promise<unknown>>(async function insertAfter(previous, chunk): Promise<unknown> {
    await previous;

    return await insert(chunk);
  }, Promise.resolve());
}

function expenseRows(groupId: string, entries: readonly ExpenseEntry[]): ExpenseRows {
  const rows: ExpenseRows = { expenses: [], payers: [], shares: [] };

  for (const entry of entries) {
    const expenseId = nextId();

    rows.expenses.push({
      id: expenseId,
      group_id: groupId,
      type: entry.type,
      title: "Hotel",
      amount: entry.total.amount,
      spent_at: "2026-05-01",
      split_method: "amounts",
      created_at: FIXTURE_NOW,
      updated_at: FIXTURE_NOW,
    });
    rows.payers.push(
      ...entry.payers.map((payer) => ({
        expense_id: expenseId,
        group_id: groupId,
        participant_id: payer.participantId,
        amount: payer.amount.amount,
      })),
    );
    rows.shares.push(
      ...entry.shares.map((share) => ({
        expense_id: expenseId,
        group_id: groupId,
        participant_id: share.participantId,
        weight: share.share.amount,
        amount: share.share.amount,
      })),
    );
  }

  return rows;
}

async function insertExpenseEntries(
  db: Kysely<Database>,
  groupId: string,
  entries: readonly ExpenseEntry[],
): Promise<void> {
  const rows = expenseRows(groupId, entries);

  await writeTransaction(db, async (trx) => {
    await insertChunks(rows.expenses, async (chunk) => await trx.insertInto("expenses").values(chunk).execute());
    await insertChunks(rows.payers, async (chunk) => await trx.insertInto("expense_payers").values(chunk).execute());
    await insertChunks(rows.shares, async (chunk) => await trx.insertInto("expense_shares").values(chunk).execute());
  });
}

function evenEntry(total: number, payerId: string, sharerIds: readonly string[]): ExpenseEntry {
  const money = fromMinorUnits(total, "EUR");

  return {
    type: "expense",
    total: money,
    payers: [{ participantId: payerId, amount: money }],
    shares: computeShares(
      money,
      "even",
      sharerIds.map((participantId) => ({ participantId })),
    ),
  };
}

function expenseType(type: string): ExpenseType {
  const known = EXPENSE_TYPES.find((candidate) => candidate === type);

  if (known === undefined) {
    throw new Error(`The settlement fixtures have an unknown expense type "${type}".`);
  }

  return known;
}

function fixtureEntries(fixture: SettlementCase): ExpenseEntry[] {
  return fixture.expenses.flatMap((expense) =>
    Array.from<unknown, ExpenseEntry>({ length: expense.repeat ?? 1 }, () => ({
      type: expenseType(expense.type),
      total: fromMinorUnits(Number(expense.total), fixture.currency),
      payers: expense.payers.map((payer) => ({
        participantId: payer.participantId,
        amount: fromMinorUnits(Number(payer.amount), fixture.currency),
      })),
      shares: expense.shares.map((share) => ({
        participantId: share.participantId,
        share: fromMinorUnits(Number(share.amount), fixture.currency),
      })),
    })),
  );
}

function expectedBalances(fixture: SettlementCase): Balances | undefined {
  const expected = fixture.expected;

  if ("error" in expected) {
    return undefined;
  }

  return {
    currencyCode: fixture.currency,
    balances: expected.balances.map((balance) => ({
      participantId: balance.participantId,
      balanceMinor: balance.amount,
    })),
    transfers: expected.transfers.map((transfer) => ({
      from: transfer.from,
      to: transfer.to,
      amountMinor: transfer.amount,
    })),
  };
}

/** Cases of settlement.json that expect balances, with the response that the balances route gives for them. */
const SETTLED_CASES = file.cases.flatMap((fixture) => {
  const expected = expectedBalances(fixture);

  return expected === undefined ? [] : [[fixture.name, fixture, expected] as const];
});

function asBalances(
  currencyCode: string,
  balances: readonly ParticipantBalance[],
  transfers: readonly Transfer[],
): Balances {
  return {
    currencyCode,
    balances: balances.map((balance) => ({
      participantId: balance.participantId,
      balanceMinor: balance.amount.toString(),
    })),
    transfers: transfers.map((transfer) => ({
      from: transfer.from,
      to: transfer.to,
      amountMinor: transfer.amount.toString(),
    })),
  };
}

describe.each(DATABASE_KINDS)("balances aggregated in SQL on %s", (kind) => {
  let database: TestDatabase;

  async function newGroup(currency: string, participantIds: readonly string[]): Promise<string> {
    const groupId = nextId();

    await insertBareGroup(database.db, groupId, currency);
    await Promise.all(
      participantIds.map(async (id, index) => {
        await insertParticipantRow(database.db, groupId, { id, name: `Participant ${index}` });
      }),
    );

    return groupId;
  }

  async function balancesOf(groupId: string, currency: string): Promise<Balances> {
    return await readGroupBalances(database.db, { id: groupId, title: "Trip", currency });
  }

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
  });

  afterAll(async () => {
    await database.destroy();
  });

  test(
    "9,009 expenses of 10^12 minor units and one with an odd total give exactly the balances of computeBalances",
    async () => {
      const [alice, bob, carol] = [nextId(), nextId(), nextId()];
      const groupId = await newGroup("EUR", [alice, bob, carol]);
      const entries = [
        ...Array.from({ length: HEAVY_EXPENSE_COUNT }, () => evenEntry(MAX_AMOUNT_MINOR, alice, [bob, carol])),
        evenEntry(ODD_TOTAL, alice, [bob, carol]),
      ];
      const expected = computeBalances(entries, "EUR");

      await insertExpenseEntries(database.db, groupId, entries);

      expect(await balancesOf(groupId, "EUR")).toEqual(asBalances("EUR", expected, computeSettlementPlan(expected)));
      expect(expected.map((balance) => balance.amount)).toEqual([
        9_009_999_999_999_999n,
        -4_505_000_000_000_000n,
        -4_504_999_999_999_999n,
      ]);
      expect(Number.isSafeInteger(Number(expected[0]?.amount))).toBe(false);
    },
    HEAVY_TEST_TIMEOUT_MS,
  );

  test("a deleted expense leaves the balances", async () => {
    const [alice, bob] = [nextId(), nextId()];
    const groupId = await newGroup("EUR", [alice, bob]);
    const kept = evenEntry(1000, alice, [alice, bob]);
    const deleted = evenEntry(600, bob, [alice, bob]);

    await insertExpenseEntries(database.db, groupId, [kept, deleted]);

    const deletedId = await database.db
      .selectFrom("expenses")
      .select("id")
      .where("group_id", "=", groupId)
      .where("amount", "=", 600)
      .executeTakeFirstOrThrow();

    await deleteExpense(database.db, groupId, deletedId.id);

    const expected = computeBalances([kept], "EUR");

    expect(await balancesOf(groupId, "EUR")).toEqual(asBalances("EUR", expected, computeSettlementPlan(expected)));
  });

  test("the balances stay exact after an expense is created, edited, deleted and purged", async () => {
    const [alice, bob, carol] = [nextId(), nextId(), nextId()];
    const groupId = await newGroup("EUR", [alice, bob, carol]);
    const [kept, changing] = [nextId(), nextId()];

    async function amounts(): Promise<Record<string, string>> {
      const { balances } = await balancesOf(groupId, "EUR");

      return Object.fromEntries(balances.map((balance) => [balance.participantId, balance.balanceMinor]));
    }

    await upsertExpense(database.db, groupId, { entityId: kept, expense: evenExpense(alice, [alice, bob], 1000) });
    await upsertExpense(database.db, groupId, { entityId: changing, expense: evenExpense(carol, [alice, carol], 600) });
    expect(await amounts()).toEqual({ [alice]: "200", [bob]: "-500", [carol]: "300" });

    await upsertExpense(database.db, groupId, { entityId: changing, expense: evenExpense(bob, [alice, carol], 1000) });
    expect(await amounts()).toEqual({ [alice]: "0", [bob]: "500", [carol]: "-500" });

    await deleteExpense(database.db, groupId, changing);
    expect(await amounts()).toEqual({ [alice]: "500", [bob]: "-500" });

    expect(await deleteExpensesDeletedBefore(database.db, groupId, FIXTURE_NOW + 1)).toEqual([changing]);
    expect(await amounts()).toEqual({ [alice]: "500", [bob]: "-500" });
  });

  test.each(SETTLED_CASES)(
    "the settlement case %s gives its expected balances and transfers",
    async (_name, fixture, expected) => {
      const participantIds = fixture.expenses.flatMap((expense) =>
        [...expense.payers, ...expense.shares].map((part) => part.participantId),
      );
      const groupId = await newGroup(fixture.currency, [...new Set(participantIds)]);

      await insertExpenseEntries(database.db, groupId, fixtureEntries(fixture));

      expect(await balancesOf(groupId, fixture.currency)).toEqual(expected);
    },
    HEAVY_TEST_TIMEOUT_MS,
  );
});
