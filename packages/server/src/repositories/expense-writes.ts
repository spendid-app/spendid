import type { Insertable } from "kysely";
import type { Database, Executor } from "../db/schema";
import type { ExpenseFields, ExpenseParts } from "../models/expenses";

/** Expense to create, at revision 1. */
export type NewExpense = ExpenseFields & {
  readonly id: string;
  readonly groupId: string;
  /** Account that created the expense, `null` for a job. */
  readonly createdBy: string | null;
  /** Time of the creation, in milliseconds since the epoch. */
  readonly createdAt: number;
};

/** New version of an expense: its fields, its revision and the time of the change. */
export type ExpenseChange = ExpenseFields & {
  readonly rev: number;
  /** Time of the change, in milliseconds since the epoch. */
  readonly updatedAt: number;
};

/** Logical deletion of an expense: its new revision and the time of the deletion. */
export type ExpenseDeletion = {
  readonly rev: number;
  /** Time of the deletion, in milliseconds since the epoch. */
  readonly deletedAt: number;
};

type ExpenseColumns = Pick<
  Insertable<Database["expenses"]>,
  "type" | "title" | "description" | "spent_at" | "amount" | "split_method" | "category_id"
>;

/** Maps the fields of an expense to its columns. */
export function expenseColumns(fields: ExpenseFields): ExpenseColumns {
  return {
    type: fields.type,
    title: fields.title,
    description: fields.description,
    spent_at: fields.date,
    amount: fields.amountMinor,
    split_method: fields.splitMethod,
    category_id: fields.categoryId,
  };
}

/** Maps the payers of an expense to the rows of `expense_payers`. */
export function payerRows(
  groupId: string,
  expenseId: string,
  payers: ExpenseParts["payers"],
): Insertable<Database["expense_payers"]>[] {
  return payers.map((payer) => ({
    expense_id: expenseId,
    group_id: groupId,
    participant_id: payer.participantId,
    amount: payer.amount,
  }));
}

/** Maps the shares of an expense to the rows of `expense_shares`. */
export function shareRows(
  groupId: string,
  expenseId: string,
  shares: ExpenseParts["shares"],
): Insertable<Database["expense_shares"]>[] {
  return shares.map((share) => ({
    expense_id: expenseId,
    group_id: groupId,
    participant_id: share.participantId,
    weight: share.input,
    amount: share.amount,
  }));
}

/**
 * Inserts an expense at revision 1, without its payers and shares.
 *
 * @param expense - Expense to create.
 */
export async function insertExpense(executor: Executor, expense: NewExpense): Promise<void> {
  await executor
    .insertInto("expenses")
    .values({
      ...expenseColumns(expense),
      id: expense.id,
      group_id: expense.groupId,
      created_by: expense.createdBy,
      created_at: expense.createdAt,
      updated_at: expense.createdAt,
    })
    .execute();
}

/**
 * Replaces the fields of an expense and its revision, without its payers and shares.
 *
 * @param groupId - Group of the expense.
 * @param expenseId - Expense to change.
 * @param change - New fields, new revision and time of the change.
 */
export async function updateExpense(
  executor: Executor,
  groupId: string,
  expenseId: string,
  change: ExpenseChange,
): Promise<void> {
  await executor
    .updateTable("expenses")
    .set({ ...expenseColumns(change), rev: change.rev, updated_at: change.updatedAt })
    .where("group_id", "=", groupId)
    .where("id", "=", expenseId)
    .execute();
}

/**
 * Replaces the payers and the shares of an expense.
 *
 * @param groupId - Group of the expense.
 * @param expenseId - Expense whose payers and shares are written.
 * @param parts - New payers and shares, at least one of each.
 */
export async function replaceExpenseParts(
  executor: Executor,
  groupId: string,
  expenseId: string,
  parts: ExpenseParts,
): Promise<void> {
  await executor
    .deleteFrom("expense_payers")
    .where("group_id", "=", groupId)
    .where("expense_id", "=", expenseId)
    .execute();
  await executor
    .deleteFrom("expense_shares")
    .where("group_id", "=", groupId)
    .where("expense_id", "=", expenseId)
    .execute();
  await executor
    .insertInto("expense_payers")
    .values(payerRows(groupId, expenseId, parts.payers))
    .execute();
  await executor
    .insertInto("expense_shares")
    .values(shareRows(groupId, expenseId, parts.shares))
    .execute();
}

/**
 * Deletes an expense logically: it leaves the balances, and its data stays until the purge of the tombstones.
 *
 * @param groupId - Group of the expense.
 * @param expenseId - Live expense to delete.
 * @param deletion - New revision and time of the deletion.
 */
export async function markExpenseDeleted(
  executor: Executor,
  groupId: string,
  expenseId: string,
  deletion: ExpenseDeletion,
): Promise<void> {
  await executor
    .updateTable("expenses")
    .set({ rev: deletion.rev, updated_at: deletion.deletedAt, deleted_at: deletion.deletedAt })
    .where("group_id", "=", groupId)
    .where("id", "=", expenseId)
    .execute();
}

/**
 * Deletes for good the expenses of a group deleted before a time, with their payers and shares.
 *
 * Their log rows stay: the row of each deletion keeps the title and the amount of its expense for the activity feed.
 *
 * @param groupId - Group of the expenses.
 * @param deletedBefore - Time before which a deleted expense goes, in milliseconds since the epoch.
 * @returns The identifiers of the expenses deleted, whose photos the caller deletes too.
 */
export async function deleteExpensesDeletedBefore(
  executor: Executor,
  groupId: string,
  deletedBefore: number,
): Promise<string[]> {
  const rows = await executor
    .deleteFrom("expenses")
    .where("group_id", "=", groupId)
    .where("deleted_at", "<", deletedBefore)
    .returning("id")
    .execute();

  return rows.map((row) => row.id);
}

/**
 * Forgets the account that created expenses, in every group and deleted expenses included, once it is deleted.
 *
 * It reads them through the index of their author, whether the account is still a member of their group or not.
 *
 * @param userId - Deleted account.
 */
export async function clearExpenseAuthor(executor: Executor, userId: string): Promise<void> {
  await executor.updateTable("expenses").set({ created_by: null }).where("created_by", "=", userId).execute();
}
