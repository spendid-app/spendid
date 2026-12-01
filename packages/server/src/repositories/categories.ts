import type { Executor } from "../db/schema";
import { nameKey } from "../utils/names";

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
 * @param categories - Categories to insert, at least one.
 */
export async function insertCategories(
  executor: Executor,
  groupId: string,
  categories: readonly NewCategory[],
): Promise<void> {
  await executor
    .insertInto("categories")
    .values(
      categories.map((category) => ({
        id: category.id,
        group_id: groupId,
        name: category.name,
        name_key: nameKey(category.name),
        icon: category.icon,
        position: category.position,
      })),
    )
    .execute();
}
