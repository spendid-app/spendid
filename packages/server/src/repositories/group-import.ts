import type { Executor } from "../db/schema";
import type { ExpenseFields, ExpenseParts } from "../models/expenses";
import { insertInChunks } from "./chunked-insert";
import { expenseColumns, payerRows, shareRows } from "./expense-writes";
import type { EpochMs } from "../utils/time";

/** Expense of an imported group, under its new identifier, with its payers and the shares the server computed. */
export type ImportedExpense = ExpenseFields &
  ExpenseParts & {
    readonly id: string;
  };

/** Account and time of an import, written on each expense as its creation. */
export type ImportOrigin = {
  readonly userId: string;
  readonly now: EpochMs;
};

/**
 * Inserts the expenses of an imported group at revision 1, with their payers and their shares.
 *
 * @param groupId - New group, whose participants and categories the expenses reference.
 * @param expenses - Expenses, each with payers and shares that sum to its amount.
 * @param origin - Account that imports the group, written as the creator of each expense, and time of the import.
 */
export async function insertImportedExpenses(
  executor: Executor,
  groupId: string,
  expenses: readonly ImportedExpense[],
  origin: ImportOrigin,
): Promise<void> {
  await insertInChunks(
    executor,
    "expenses",
    expenses.map((expense) => ({
      id: expense.id,
      group_id: groupId,
      ...expenseColumns(expense),
      created_by: origin.userId,
      created_at: origin.now,
      updated_at: origin.now,
    })),
  );
  await insertInChunks(
    executor,
    "expense_payers",
    expenses.flatMap((expense) => payerRows(groupId, expense.id, expense.payers)),
  );
  await insertInChunks(
    executor,
    "expense_shares",
    expenses.flatMap((expense) => shareRows(groupId, expense.id, expense.shares)),
  );
}
