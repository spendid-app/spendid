import type { ExpressionBuilder, RawBuilder } from "kysely";
import { aggregateAsText, parseAggregate } from "../db/dialect/aggregate";
import type { Database, Executor } from "../db/schema";
import type { ExpenseFields, ExpenseParts, StoredPayer, StoredShare } from "../models/expenses";

/** Amount of an expense and the sums of the amounts of its payers and of its shares, exact, in minor units. */
export type ExpenseTotals = {
  readonly amount: bigint;
  /** Sum of the amounts paid by the payers, zero without a payer. */
  readonly paid: bigint;
  /** Sum of the shares owed, zero without a share. */
  readonly owed: bigint;
};

/** Expense as the server stores it, deleted or not, with its payers and shares. */
export type StoredExpense = ExpenseFields &
  ExpenseParts & {
    readonly rev: number;
    /** Time of the logical deletion, in milliseconds since the epoch; `null` while the expense is live. */
    readonly deletedAt: number | null;
  };

type ExpensePart = "expense_payers" | "expense_shares";

function sumOfPart(eb: ExpressionBuilder<Database, "expenses">, part: ExpensePart): RawBuilder<string> {
  return aggregateAsText(
    eb
      .selectFrom(part)
      .select((parts) => parts.fn.sum("amount").as("total"))
      .whereRef(`${part}.expense_id`, "=", "expenses.id")
      .whereRef(`${part}.group_id`, "=", "expenses.group_id"),
  );
}

/**
 * Reads the amount of an expense with the sums of its payers and of its shares, in one query.
 *
 * @param expenseId - Expense to read, deleted or not.
 * @returns The totals, or `undefined` when the group has no such expense.
 */
export async function readExpenseTotals(
  executor: Executor,
  groupId: string,
  expenseId: string,
): Promise<ExpenseTotals | undefined> {
  const row = await executor
    .selectFrom("expenses")
    .select((eb) => ["amount", sumOfPart(eb, "expense_payers").as("paid"), sumOfPart(eb, "expense_shares").as("owed")])
    .where("group_id", "=", groupId)
    .where("id", "=", expenseId)
    .executeTakeFirst();

  if (row === undefined) {
    return undefined;
  }

  return {
    amount: BigInt(row.amount),
    paid: parseAggregate(row.paid),
    owed: parseAggregate(row.owed),
  };
}

/**
 * Tells whether a group has an expense, deleted expenses included.
 *
 * @param groupId - Group to check.
 */
export async function hasAnyExpense(executor: Executor, groupId: string): Promise<boolean> {
  const row = await executor.selectFrom("expenses").select("id").where("group_id", "=", groupId).executeTakeFirst();

  return row !== undefined;
}

/**
 * Tells whether a group has a given expense that is not deleted, reimbursements included.
 *
 * @param expenseId - Expense to look for.
 */
export async function hasLiveExpense(executor: Executor, groupId: string, expenseId: string): Promise<boolean> {
  const row = await executor
    .selectFrom("expenses")
    .select("id")
    .where("group_id", "=", groupId)
    .where("id", "=", expenseId)
    .where("deleted_at", "is", null)
    .executeTakeFirst();

  return row !== undefined;
}

/**
 * Counts the live expenses of a group, reimbursements included and deleted expenses left out.
 *
 * @param groupId - Group whose expenses are counted.
 */
export async function countLiveExpenses(executor: Executor, groupId: string): Promise<number> {
  const row = await executor
    .selectFrom("expenses")
    .select(({ fn }) => fn.countAll<number>().as("count"))
    .where("group_id", "=", groupId)
    .where("deleted_at", "is", null)
    .executeTakeFirstOrThrow();

  return row.count;
}

async function readPayers(executor: Executor, groupId: string, expenseId: string): Promise<StoredPayer[]> {
  const rows = await executor
    .selectFrom("expense_payers")
    .select(["participant_id", "amount"])
    .where("group_id", "=", groupId)
    .where("expense_id", "=", expenseId)
    .execute();

  return rows.map((row) => ({
    participantId: row.participant_id,
    amount: row.amount,
  }));
}

async function readShares(executor: Executor, groupId: string, expenseId: string): Promise<StoredShare[]> {
  const rows = await executor
    .selectFrom("expense_shares")
    .select(["participant_id", "weight", "amount"])
    .where("group_id", "=", groupId)
    .where("expense_id", "=", expenseId)
    .execute();

  return rows.map((row) => ({
    participantId: row.participant_id,
    input: row.weight,
    amount: row.amount,
  }));
}

/**
 * Reads an expense of a group with its payers and its shares.
 *
 * @param expenseId - Expense to read, deleted or not.
 * @returns The expense, or `undefined` when the group has no such expense; its payers and shares come in no order.
 */
export async function readExpense(
  executor: Executor,
  groupId: string,
  expenseId: string,
): Promise<StoredExpense | undefined> {
  const row = await executor
    .selectFrom("expenses")
    .select(["type", "title", "description", "spent_at", "amount", "split_method", "category_id", "rev", "deleted_at"])
    .where("group_id", "=", groupId)
    .where("id", "=", expenseId)
    .executeTakeFirst();

  if (row === undefined) {
    return undefined;
  }

  return {
    type: row.type,
    title: row.title,
    description: row.description,
    date: row.spent_at,
    amountMinor: row.amount,
    splitMethod: row.split_method,
    categoryId: row.category_id,
    payers: await readPayers(executor, groupId, expenseId),
    shares: await readShares(executor, groupId, expenseId),
    rev: row.rev,
    deletedAt: row.deleted_at,
  };
}
