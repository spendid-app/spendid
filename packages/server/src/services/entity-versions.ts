import type { CurrentVersion } from "../models/mutation-results";
import { readCategory } from "../repositories/category-reads";
import { readExpense } from "../repositories/expense-reads";
import { findParticipant } from "../repositories/participant-reads";
import type { BatchContext } from "./batch-context";
import { toExpense } from "./expense-views";

/** Version the server holds of an entity, which a mutation compares with its base revision. */
export type EntityVersion = {
  readonly rev: number;
  /** The entity as the clients read it, `null` for a tombstone: an entity deleted but kept until the purge. */
  readonly current: CurrentVersion | null;
};

/** Reads the version of an entity of one kind, under the lock of the batch. */
export type EntityVersionReader = (batch: BatchContext, entityId: string) => Promise<EntityVersion | undefined>;

/**
 * Reads the version of a participant, which is gone for good once deleted.
 *
 * @returns The version, or `undefined` when the group has no such participant.
 */
export async function readParticipantVersion(
  batch: BatchContext,
  participantId: string,
): Promise<EntityVersion | undefined> {
  const participant = await findParticipant(batch.trx, batch.groupId, participantId);

  return participant === undefined
    ? undefined
    : {
        rev: participant.rev,
        current: participant,
      };
}

/**
 * Reads the version of a category, which is gone for good once deleted.
 *
 * @returns The version, or `undefined` when the group has no such category.
 */
export async function readCategoryVersion(batch: BatchContext, categoryId: string): Promise<EntityVersion | undefined> {
  const category = await readCategory(batch.trx, batch.groupId, categoryId);

  return category === undefined
    ? undefined
    : {
        rev: category.rev,
        current: {
          id: categoryId,
          ...category,
        },
      };
}

/**
 * Reads the version of an expense, whose tombstone stays until the purge once deleted.
 *
 * @returns The version, `current` being `null` for a deleted expense, or `undefined` when the group has no such
 *   expense.
 */
export async function readExpenseVersion(batch: BatchContext, expenseId: string): Promise<EntityVersion | undefined> {
  const expense = await readExpense(batch.trx, batch.groupId, expenseId);

  if (expense === undefined) {
    return undefined;
  }

  return {
    rev: expense.rev,
    current: expense.deletedAt === null ? toExpense(expenseId, expense) : null,
  };
}
