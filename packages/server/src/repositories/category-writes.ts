import { sql } from "kysely";
import type { Executor } from "../db/schema";
import { nameKey } from "../utils/names";
import { insertInChunks } from "./chunked-insert";

/** Category to insert into a group. */
export type NewCategory = {
  readonly id: string;
  /** Name, already trimmed; its case-insensitive key is derived from it. */
  readonly name: string;
  readonly icon: string;
  /** Place of the category in the list of the group. */
  readonly position: number;
};

/**
 * Inserts categories into a group, with the keys that keep their names unique in it.
 *
 * @param groupId - Group that gets the categories.
 * @param categories - Categories to insert, in as many statements as they need; none writes nothing.
 */
export async function insertCategories(
  executor: Executor,
  groupId: string,
  categories: readonly NewCategory[],
): Promise<void> {
  await insertInChunks(
    executor,
    "categories",
    categories.map((category) => ({
      id: category.id,
      group_id: groupId,
      name: category.name,
      name_key: nameKey(category.name),
      icon: category.icon,
      position: category.position,
    })),
  );
}

/** Name, icon and place that a change of a category writes. */
export type CategoryChange = {
  /** Name, already trimmed; its case-insensitive key is derived from it. */
  readonly name: string;
  readonly icon: string;
  readonly position: number;
};

/**
 * Changes the name, the icon or the place of a category, raising its revision.
 *
 * @param groupId - Group of the category.
 * @param categoryId - Category to change.
 * @param change - Name, icon and place to write.
 * @throws {Error} The group has no such category.
 */
export async function updateCategory(
  executor: Executor,
  groupId: string,
  categoryId: string,
  change: CategoryChange,
): Promise<void> {
  const result = await executor
    .updateTable("categories")
    .set({
      name: change.name,
      name_key: nameKey(change.name),
      icon: change.icon,
      position: change.position,
      rev: sql<number>`rev + 1`,
    })
    .where("group_id", "=", groupId)
    .where("id", "=", categoryId)
    .executeTakeFirst();

  if (result.numUpdatedRows === 0n) {
    throw new Error(`The category ${categoryId} of the group ${groupId} does not exist.`);
  }
}

/**
 * Deletes a category for good; the caller first leaves its expenses without a category.
 *
 * @param groupId - Group of the category.
 * @param categoryId - Category to delete.
 */
export async function deleteCategory(executor: Executor, groupId: string, categoryId: string): Promise<void> {
  await executor.deleteFrom("categories").where("group_id", "=", groupId).where("id", "=", categoryId).execute();
}
