import type { ExpressionBuilder, RawBuilder } from "kysely";
import { aggregateAsText, parseAggregate } from "../db/dialect/aggregate";
import type { Database, Executor } from "../db/schema";

/** Amount of an expense and the sums of the amounts of its payers and of its shares, exact, in minor units. */
export type ExpenseTotals = {
  readonly amount: bigint;
  /** Sum of the amounts paid by the payers, zero without a payer. */
  readonly paid: bigint;
  /** Sum of the shares owed, zero without a share. */
  readonly owed: bigint;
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
