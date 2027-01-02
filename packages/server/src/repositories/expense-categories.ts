import type { Executor } from "../db/schema";

/**
 * Leaves the expenses of a category without a category, before the category is deleted.
 *
 * Neither database can do it on the deletion itself: SQLite has no `ON DELETE SET NULL` on one column of a composite
 * key. The expenses keep their revision and their update time: nobody edited them, and a change that a client made on
 * that revision still applies.
 */
export async function clearExpenseCategory(executor: Executor, groupId: string, categoryId: string): Promise<void> {
  await executor
    .updateTable("expenses")
    .set({ category_id: null })
    .where("group_id", "=", groupId)
    .where("category_id", "=", categoryId)
    .execute();
}
