import type { MutationOutcome } from "../../models/mutation-results";
import type { Mutation, MutationOf } from "../../models/mutations";
import type { BatchContext } from "./batch-context";
import { applyCategoryDelete, applyCategoryUpsert } from "../groups/categories";
import { applyExpenseDelete, applyExpenseUpsert } from "../expenses/expenses";
import { applyGroupUpdate } from "../groups/group-settings";
import { assertDeleteBase, assertGroupBase, assertUpsertBase } from "./mutation-conflicts";
import { appliedDeleteOutcome, appliedUpsertOutcome } from "./mutation-outcomes";
import { applyParticipantDelete, applyParticipantUpsert } from "../groups/participants";
import { assertNoDuplicateReimbursement } from "../expenses/reimbursement-duplicates";

async function applyGroupMutation(batch: BatchContext, mutation: MutationOf<"group.update">): Promise<MutationOutcome> {
  const { baseRev, title, description, icon, currencyCode } = mutation;

  await assertGroupBase(batch, baseRev);

  const applied = await applyGroupUpdate(
    batch.trx,
    batch.groupId,
    { title, description, icon, currencyCode },
    batch.log,
  );

  return appliedUpsertOutcome(applied);
}

async function applyParticipantUpsertMutation(
  batch: BatchContext,
  mutation: MutationOf<"participant.upsert">,
): Promise<MutationOutcome> {
  await assertUpsertBase(batch, "participant", mutation);

  return appliedUpsertOutcome(
    await applyParticipantUpsert(batch.trx, batch.groupId, mutation, batch.limits, batch.log),
  );
}

async function applyParticipantDeleteMutation(
  batch: BatchContext,
  mutation: MutationOf<"participant.delete">,
): Promise<MutationOutcome> {
  await assertDeleteBase(batch, "participant", mutation);

  return appliedDeleteOutcome(await applyParticipantDelete(batch.trx, batch.groupId, mutation.entityId, batch.log));
}

async function applyCategoryUpsertMutation(
  batch: BatchContext,
  mutation: MutationOf<"category.upsert">,
): Promise<MutationOutcome> {
  await assertUpsertBase(batch, "category", mutation);

  return appliedUpsertOutcome(await applyCategoryUpsert(batch.trx, batch.groupId, mutation, batch.log));
}

async function applyCategoryDeleteMutation(
  batch: BatchContext,
  mutation: MutationOf<"category.delete">,
): Promise<MutationOutcome> {
  await assertDeleteBase(batch, "category", mutation);

  return appliedDeleteOutcome(await applyCategoryDelete(batch.trx, batch.groupId, mutation.entityId, batch.log));
}

async function applyExpenseUpsertMutation(
  batch: BatchContext,
  mutation: MutationOf<"expense.upsert">,
): Promise<MutationOutcome> {
  if ((await assertUpsertBase(batch, "expense", mutation)) === "creation") {
    await assertNoDuplicateReimbursement(batch, mutation);
  }

  return appliedUpsertOutcome(await applyExpenseUpsert(batch.trx, batch.groupId, mutation, batch.limits, batch.log));
}

async function applyExpenseDeleteMutation(
  batch: BatchContext,
  mutation: MutationOf<"expense.delete">,
): Promise<MutationOutcome> {
  await assertDeleteBase(batch, "expense", mutation);

  return appliedDeleteOutcome(await applyExpenseDelete(batch.trx, batch.groupId, mutation.entityId, batch.log));
}

/**
 * Applies one validated mutation with the service of its type, in the savepoint the batch opened for it.
 *
 * @param mutation - Mutation whose payload matches the schema of its type.
 * @throws {MutationConflict} The mutation was not made on the version the server holds; the batch answers it
 *   without storing it.
 * @throws {MutationRejection} The mutation breaks a rule; the batch rolls back its savepoint and rejects it alone.
 */
export async function applyMutation(batch: BatchContext, mutation: Mutation): Promise<MutationOutcome> {
  switch (mutation.type) {
    case "group.update":
      return await applyGroupMutation(batch, mutation);
    case "participant.upsert":
      return await applyParticipantUpsertMutation(batch, mutation);
    case "participant.delete":
      return await applyParticipantDeleteMutation(batch, mutation);
    case "category.upsert":
      return await applyCategoryUpsertMutation(batch, mutation);
    case "category.delete":
      return await applyCategoryDeleteMutation(batch, mutation);
    case "expense.upsert":
      return await applyExpenseUpsertMutation(batch, mutation);
    case "expense.delete":
      return await applyExpenseDeleteMutation(batch, mutation);
    default:
      return refuseUnhandledType(mutation);
  }
}

function refuseUnhandledType(_mutation: never): never {
  throw new Error("The mutation has a type that no service applies.");
}
