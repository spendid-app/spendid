import { sql } from "kysely";
import type { Executor } from "../db/schema";
import type { LoggedExpense } from "../models/expenses";

/**
 * Leaves the expenses of a category without a category, before the category is deleted.
 *
 * Neither database can do it on the deletion itself: SQLite has no `ON DELETE SET NULL` on one column of a composite
 * key. Live expenses get a new revision and update time, so that a client still editing the old version gets a
 * conflict; deleted expenses only lose the reference.
 *
 * @param groupId - Group of the category.
 * @param categoryId - Category about to be deleted.
 * @param now - Time of the change, in milliseconds since the epoch.
 * @returns The live expenses whose category was reset, with their title and amount, in the order of their identifiers.
 */
export async function resetExpenseCategory(
  executor: Executor,
  groupId: string,
  categoryId: string,
  now: number,
): Promise<LoggedExpense[]> {
  const live = await executor
    .updateTable("expenses")
    .set({
      category_id: null,
      rev: sql<number>`rev + 1`,
      updated_at: now,
    })
    .where("group_id", "=", groupId)
    .where("category_id", "=", categoryId)
    .where("deleted_at", "is", null)
    .returning(["id", "title", "amount"])
    .execute();

  await executor
    .updateTable("expenses")
    .set({ category_id: null })
    .where("group_id", "=", groupId)
    .where("category_id", "=", categoryId)
    .execute();

  return live
    .map((row) => ({
      id: row.id,
      title: row.title,
      amountMinor: row.amount,
    }))
    .toSorted((a, b) => (a.id < b.id ? -1 : 1));
}
