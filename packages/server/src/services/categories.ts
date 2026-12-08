import { MAX_CATEGORIES_PER_GROUP } from "@spendid/shared";
import type { Transaction } from "kysely";
import type { Database, Executor } from "../db/schema";
import type { Category, CategoryUpsert } from "../models/categories";
import type { AppliedDelete, AppliedUpsert } from "../models/mutations";
import { appendLogEntry } from "../repositories/change-log";
import {
  countCategories,
  isCategoryNameTaken,
  listCategories,
  nextCategoryPosition,
  readCategory,
} from "../repositories/category-reads";
import type { StoredCategory } from "../repositories/category-reads";
import { deleteCategory, insertCategories, updateCategory } from "../repositories/category-writes";
import type { CategoryChange } from "../repositories/category-writes";
import { resetExpenseCategory } from "../repositories/expense-categories";
import { readExpenses } from "../repositories/expense-reads";
import { MutationRejection } from "../utils/errors";
import { expenseLogEntry } from "./expense-log";
import { appendLogEntries, logEntry } from "./log-entries";
import type { LogContext } from "./log-entries";

type ChangedField = keyof CategoryChange;

function changedFields(current: StoredCategory, next: CategoryChange): ChangedField[] {
  const fields: readonly (readonly [ChangedField, boolean])[] = [
    ["name", next.name !== current.name],
    ["icon", next.icon !== current.icon],
    ["position", next.position !== current.position],
  ];

  return fields.filter(([, changed]) => changed).map(([field]) => field);
}

async function createCategory(
  trx: Transaction<Database>,
  groupId: string,
  upsert: CategoryUpsert,
  context: LogContext,
): Promise<AppliedUpsert> {
  if ((await countCategories(trx, groupId)) >= MAX_CATEGORIES_PER_GROUP) {
    throw new MutationRejection("limit_reached", "The group already has the maximum number of categories.");
  }

  await insertCategories(trx, groupId, [
    {
      id: upsert.entityId,
      name: upsert.name,
      icon: upsert.icon,
      position: upsert.position ?? (await nextCategoryPosition(trx, groupId)),
    },
  ]);

  const { seq } = await appendLogEntry(trx, groupId, logEntry("category", upsert.entityId, "upsert", context));

  return {
    rev: 1,
    seq,
  };
}

async function changeCategory(
  trx: Transaction<Database>,
  groupId: string,
  current: StoredCategory,
  upsert: CategoryUpsert,
  context: LogContext,
): Promise<AppliedUpsert> {
  const next: CategoryChange = {
    name: upsert.name,
    icon: upsert.icon,
    position: upsert.position ?? current.position,
  };

  await updateCategory(trx, groupId, upsert.entityId, next);

  const { seq } = await appendLogEntry(
    trx,
    groupId,
    logEntry("category", upsert.entityId, "upsert", context, { fields: changedFields(current, next) }),
  );

  return {
    rev: current.rev + 1,
    seq,
  };
}

/**
 * Applies a `category.upsert`: creates the category, or changes its name, icon or place, and writes its log row.
 *
 * Names are unique within a group, case-insensitive. A creation without a place goes last. A group holds at most
 * {@link MAX_CATEGORIES_PER_GROUP} categories; a change of one is accepted at the limit.
 *
 * @param trx - Transaction, or savepoint, of the mutation; the caller holds the group lock.
 * @param groupId - Group of the category.
 * @param upsert - Validated category, name, icon and place.
 * @param context - Account behind the mutation, and time of the change.
 * @returns The new revision and the number of the log row.
 * @throws {MutationRejection} `name_taken` when another category of the group has the name, `limit_reached` when a
 *   creation exceeds the categories of the group.
 */
export async function applyCategoryUpsert(
  trx: Transaction<Database>,
  groupId: string,
  upsert: CategoryUpsert,
  context: LogContext,
): Promise<AppliedUpsert> {
  if (await isCategoryNameTaken(trx, groupId, upsert.name, upsert.entityId)) {
    throw new MutationRejection("name_taken", "Another category of the group already has this name.");
  }

  const current = await readCategory(trx, groupId, upsert.entityId);

  if (current === undefined) {
    return await createCategory(trx, groupId, upsert, context);
  }

  return await changeCategory(trx, groupId, current, upsert, context);
}

/**
 * Applies a `category.delete`: leaves its expenses without a category, deletes it for good, and writes the log rows.
 *
 * Each live expense of the category gets a new revision and its own log row, which names its title, its amount and the
 * changed field `categoryId`, written before the row of the category; deleted expenses only lose the reference.
 * Deleting a category that is already gone does nothing.
 *
 * @param trx - Transaction, or savepoint, of the mutation; the caller holds the group lock.
 * @param groupId - Group of the category.
 * @param categoryId - Category to delete.
 * @param context - Account behind the mutation, and time of the change.
 * @returns The number of the log row of the category, `null` when it was already gone.
 */
export async function applyCategoryDelete(
  trx: Transaction<Database>,
  groupId: string,
  categoryId: string,
  context: LogContext,
): Promise<AppliedDelete> {
  if ((await readCategory(trx, groupId, categoryId)) === undefined) {
    return { seq: null };
  }

  const resetIds = await resetExpenseCategory(trx, groupId, categoryId, context.now);
  const resetExpenses = await readExpenses(trx, groupId, resetIds);

  await deleteCategory(trx, groupId, categoryId);
  await appendLogEntries(
    trx,
    groupId,
    resetIds.flatMap((expenseId) => {
      const expense = resetExpenses.get(expenseId);

      return expense === undefined
        ? []
        : [
            expenseLogEntry(
              {
                ...expense,
                id: expenseId,
              },
              "upsert",
              context,
              { fields: ["categoryId"] },
            ),
          ];
    }),
  );

  const { seq } = await appendLogEntry(trx, groupId, logEntry("category", categoryId, "delete", context));

  return { seq };
}

/**
 * Reads the categories of a group.
 *
 * @param groupId - Group whose categories are read; the caller checked that the account is a member.
 * @returns The categories, in the order of their positions.
 */
export async function readGroupCategories(executor: Executor, groupId: string): Promise<Category[]> {
  return await listCategories(executor, groupId);
}
