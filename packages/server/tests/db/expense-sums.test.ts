import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { sql } from "kysely";
import type { Transaction } from "kysely";
import { migrateToLatest } from "../../src/db/migrator";
import type { Database } from "../../src/db/schema";
import { writeTransaction } from "../../src/db/transaction";
import { checkExpenseSums, ExpenseSumMismatchError } from "../../src/services/expense-checks";
import { mutationRejectionOutcome, rejectionOf } from "../rejection";
import { DATABASE_KINDS, openEmptyDatabase } from "./databases";
import type { TestDatabase } from "./databases";

const NOW = 1_764_000_000_000;

const GROUP_ID = "0190a5c0-0000-7000-8000-000000000001";
const ALICE_ID = "0190a5c0-0000-7000-8000-000000000002";
const BOB_ID = "0190a5c0-0000-7000-8000-000000000003";

const AMOUNT = 3000;

type Part = {
  readonly participantId: string;
  readonly amount: number;
};

type ExpenseInput = {
  readonly id: string;
  readonly payers: readonly Part[];
  readonly shares: readonly Part[];
};

const EVEN_SHARES: readonly Part[] = [
  {
    participantId: ALICE_ID,
    amount: AMOUNT / 2,
  },
  {
    participantId: BOB_ID,
    amount: AMOUNT / 2,
  },
];

const ALICE_PAYS: readonly Part[] = [
  {
    participantId: ALICE_ID,
    amount: AMOUNT,
  },
];

let lastExpense = 0;

function nextExpenseId(): string {
  lastExpense += 1;

  return `0190a5c0-0000-7000-8000-${(0x100 + lastExpense).toString(16).padStart(12, "0")}`;
}

/** Runs a mutation in its own savepoint, as a batch does: a failure undoes the mutation alone, then is rethrown. */
async function inSavepoint(trx: Transaction<Database>, mutation: () => Promise<void>): Promise<void> {
  await sql`savepoint mutation`.execute(trx);

  try {
    await mutation();
  } catch (error) {
    await sql`rollback to savepoint mutation`.execute(trx);
    throw error;
  } finally {
    await sql`release savepoint mutation`.execute(trx);
  }
}

/** Writes an expense with its payers and shares, then checks its sums last, as a mutation does. */
async function writeExpense(trx: Transaction<Database>, expense: ExpenseInput): Promise<void> {
  await trx
    .insertInto("expenses")
    .values({
      id: expense.id,
      group_id: GROUP_ID,
      type: "expense",
      title: "Dinner",
      amount: AMOUNT,
      spent_at: "2026-11-26",
      split_method: "amounts",
      created_at: NOW,
      updated_at: NOW,
    })
    .execute();
  await trx
    .insertInto("expense_payers")
    .values(
      expense.payers.map((payer) => ({
        expense_id: expense.id,
        group_id: GROUP_ID,
        participant_id: payer.participantId,
        amount: payer.amount,
      })),
    )
    .execute();
  await trx
    .insertInto("expense_shares")
    .values(
      expense.shares.map((share) => ({
        expense_id: expense.id,
        group_id: GROUP_ID,
        participant_id: share.participantId,
        amount: share.amount,
      })),
    )
    .execute();
  await checkExpenseSums(trx, GROUP_ID, expense.id);
}

describe.each(DATABASE_KINDS)("checkExpenseSums on %s", (kind) => {
  let database: TestDatabase;

  async function readExpenseIds(): Promise<string[]> {
    const rows = await database.db.selectFrom("expenses").select("id").orderBy("id").execute();

    return rows.map((row) => row.id);
  }

  async function countParts(expenseId: string): Promise<number> {
    const payers = await database.db
      .selectFrom("expense_payers")
      .select("participant_id")
      .where("expense_id", "=", expenseId)
      .execute();
    const shares = await database.db
      .selectFrom("expense_shares")
      .select("participant_id")
      .where("expense_id", "=", expenseId)
      .execute();

    return payers.length + shares.length;
  }

  /** Sends a batch of a broken expense then a valid one, and returns the error of the broken one. */
  async function sendBatch(broken: ExpenseInput, valid: ExpenseInput): Promise<unknown> {
    return await writeTransaction(database.db, async (trx) => {
      const failure = await rejectionOf(inSavepoint(trx, () => writeExpense(trx, broken)));

      await inSavepoint(trx, () => writeExpense(trx, valid));

      return failure;
    });
  }

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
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
    await database.db
      .insertInto("participants")
      .values([
        {
          id: ALICE_ID,
          group_id: GROUP_ID,
          name: "Alice",
          name_key: "alice",
        },
        {
          id: BOB_ID,
          group_id: GROUP_ID,
          name: "Bob",
          name_key: "bob",
        },
      ])
      .execute();
  });

  afterAll(async () => {
    await database.destroy();
  });

  test("accepts an expense whose payers and shares each sum to its amount", async () => {
    const id = nextExpenseId();

    await writeTransaction(database.db, (trx) =>
      writeExpense(trx, {
        id,
        payers: [
          {
            participantId: ALICE_ID,
            amount: 1000,
          },
          {
            participantId: BOB_ID,
            amount: 2000,
          },
        ],
        shares: EVEN_SHARES,
      }),
    );

    expect(await readExpenseIds()).toContain(id);
  });

  test("fails the savepoint of a mutation whose payers do not sum to the amount, and the batch goes on", async () => {
    const broken = nextExpenseId();
    const valid = nextExpenseId();
    const failure = await sendBatch(
      {
        id: broken,
        payers: [
          {
            participantId: ALICE_ID,
            amount: AMOUNT - 1,
          },
        ],
        shares: EVEN_SHARES,
      },
      {
        id: valid,
        payers: ALICE_PAYS,
        shares: EVEN_SHARES,
      },
    );

    expect(failure).toBeInstanceOf(ExpenseSumMismatchError);
    expect(failure).toMatchObject({
      part: "payers",
      message: `The payers of the expense ${broken} do not sum to its amount.`,
    });
    expect(mutationRejectionOutcome(failure)).toEqual({
      code: "invalid_mutation",
      detail: "balance.payers_sum_mismatch",
    });
    expect(await readExpenseIds()).not.toContain(broken);
    expect(await readExpenseIds()).toContain(valid);
    expect(await countParts(broken)).toBe(0);
    expect(await countParts(valid)).toBe(3);
  });

  test("fails the savepoint of a mutation whose shares do not sum to the amount, and the batch goes on", async () => {
    const broken = nextExpenseId();
    const valid = nextExpenseId();
    const failure = await sendBatch(
      {
        id: broken,
        payers: ALICE_PAYS,
        shares: [
          {
            participantId: ALICE_ID,
            amount: AMOUNT / 2,
          },
          {
            participantId: BOB_ID,
            amount: AMOUNT / 2 + 1,
          },
        ],
      },
      {
        id: valid,
        payers: ALICE_PAYS,
        shares: EVEN_SHARES,
      },
    );

    expect(failure).toBeInstanceOf(ExpenseSumMismatchError);
    expect(failure).toMatchObject({ part: "shares" });
    expect(mutationRejectionOutcome(failure)).toEqual({
      code: "invalid_mutation",
      detail: "balance.shares_sum_mismatch",
    });
    expect(await readExpenseIds()).not.toContain(broken);
    expect(await readExpenseIds()).toContain(valid);
  });

  test("refuses to check an expense the group does not have", async () => {
    const failure = await rejectionOf(
      writeTransaction(database.db, (trx) => checkExpenseSums(trx, GROUP_ID, nextExpenseId())),
    );

    expect(String(failure)).toContain("does not exist.");
  });
});
