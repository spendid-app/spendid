import { MAX_CATEGORY_POSITION } from "@spendid/shared";
import type { Executor } from "../db/schema";
import type { Category } from "../models/categories";
import type { IdRange } from "../models/snapshot";
import { nameKey } from "../utils/names";

/** What a change of a category reads of its current state. */
export type StoredCategory = {
  readonly name: string;
  readonly icon: string;
  readonly position: number;
  readonly rev: number;
};

/**
 * Lists the categories of a group.
 *
 * @param groupId - Group whose categories are read.
 * @returns The categories, in the order of their positions, then of their names.
 */
export async function listCategories(executor: Executor, groupId: string): Promise<Category[]> {
  return await executor
    .selectFrom("categories")
    .select(["id", "name", "icon", "position", "rev"])
    .where("group_id", "=", groupId)
    .orderBy("position")
    .orderBy("name_key")
    .execute();
}

/**
 * Counts the categories of a group.
 *
 * @param groupId - Group whose categories are counted.
 */
export async function countCategories(executor: Executor, groupId: string): Promise<number> {
  const row = await executor
    .selectFrom("categories")
    .select(({ fn }) => fn.countAll<number>().as("count"))
    .where("group_id", "=", groupId)
    .executeTakeFirstOrThrow();

  return row.count;
}

/**
 * Reads categories of a group as the clients read them.
 *
 * @param groupId - Group of the categories.
 * @param categoryIds - Categories to read.
 * @returns The categories the group has, in no order; one it lacks is left out.
 */
export async function findCategories(
  executor: Executor,
  groupId: string,
  categoryIds: readonly string[],
): Promise<Category[]> {
  if (categoryIds.length === 0) {
    return [];
  }

  return await executor
    .selectFrom("categories")
    .select(["id", "name", "icon", "position", "rev"])
    .where("group_id", "=", groupId)
    .where("id", "in", categoryIds)
    .execute();
}

/**
 * Reads categories of a group in the order of their identifiers, after one of them.
 *
 * @param groupId - Group whose categories are read.
 * @param range - Identifier after which they start, and how many to read at most.
 * @returns The categories.
 */
export async function listCategoriesAfter(executor: Executor, groupId: string, range: IdRange): Promise<Category[]> {
  let query = executor
    .selectFrom("categories")
    .select(["id", "name", "icon", "position", "rev"])
    .where("group_id", "=", groupId);

  if (range.after !== undefined) {
    query = query.where("id", ">", range.after);
  }

  return await query.orderBy("id").limit(range.limit).execute();
}

/**
 * Reads the current state of a category of a group.
 *
 * @param groupId - Group of the category.
 * @param categoryId - Category to read.
 * @returns Its state, or `undefined` when the group has no such category.
 */
export async function readCategory(
  executor: Executor,
  groupId: string,
  categoryId: string,
): Promise<StoredCategory | undefined> {
  return await executor
    .selectFrom("categories")
    .select(["name", "icon", "position", "rev"])
    .where("group_id", "=", groupId)
    .where("id", "=", categoryId)
    .executeTakeFirst();
}

/**
 * Tells whether another category of a group already has a name, case-insensitive.
 *
 * @param groupId - Group to look in.
 * @param name - Name to look for, already trimmed.
 * @param exceptId - Category left out of the search, the one being created or renamed.
 */
export async function isCategoryNameTaken(
  executor: Executor,
  groupId: string,
  name: string,
  exceptId: string,
): Promise<boolean> {
  const row = await executor
    .selectFrom("categories")
    .select("id")
    .where("group_id", "=", groupId)
    .where("name_key", "=", nameKey(name))
    .where("id", "!=", exceptId)
    .executeTakeFirst();

  return row !== undefined;
}

/**
 * Reads the place that a category added at the end of the list of a group gets.
 *
 * @param groupId - Group of the category.
 * @returns One more than the largest position of the group, 0 for a group without categories, and never more than
 *   {@link MAX_CATEGORY_POSITION}: a category already there shares its place with the new one.
 */
export async function nextCategoryPosition(executor: Executor, groupId: string): Promise<number> {
  const row = await executor
    .selectFrom("categories")
    .select(({ fn }) => fn.max("position").as("last"))
    .where("group_id", "=", groupId)
    .executeTakeFirstOrThrow();

  return row.last === null ? 0 : Math.min(row.last + 1, MAX_CATEGORY_POSITION);
}
