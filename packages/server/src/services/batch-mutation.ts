import { inSavepoint } from "../db/transaction";
import type { MutationOutcome, MutationResult } from "../models/mutation-results";
import { mutationSchema } from "../models/mutations";
import type { Mutation, MutationEnvelope } from "../models/mutations";
import { findStoredResult, insertStoredResult } from "../repositories/applied-mutations";
import { MutationRejection } from "../utils/errors";
import type { BatchContext } from "./batch-context";
import { noteRejectedCreation } from "./batch-dependencies";
import { conflictOutcome, MutationConflict } from "./mutation-conflicts";
import { applyMutation } from "./mutation-dispatch";
import { rejectedOutcome } from "./mutation-outcomes";

function newResult(mutationId: string, outcome: MutationOutcome): MutationResult {
  return {
    mutationId,
    ...outcome,
    replayed: false,
  };
}

/**
 * Reads the payload of a mutation with the schema of its type.
 *
 * The route checked only the envelope, so that an invalid payload is rejected here, alone.
 *
 * @throws {MutationRejection} `invalid_mutation` for an unknown type or a payload its schema refuses.
 */
function parseMutation(envelope: MutationEnvelope): Mutation {
  const parsed = mutationSchema.safeParse(envelope);

  if (!parsed.success) {
    throw new MutationRejection("invalid_mutation", "The mutation has an unknown type or does not match its schema.");
  }

  return parsed.data;
}

/** Stores the result of a new mutation, to answer it again when the mutation comes back, and returns it. */
async function storeResult(batch: BatchContext, mutationId: string, outcome: MutationOutcome): Promise<MutationResult> {
  await insertStoredResult(
    batch.trx,
    batch.groupId,
    {
      mutationId,
      ...outcome,
    },
    batch.log.now,
  );

  return newResult(mutationId, outcome);
}

/** Validates and applies a new mutation, then stores its result with its writes, in the savepoint of the caller. */
async function applyAndStore(batch: BatchContext, envelope: MutationEnvelope): Promise<MutationResult> {
  return await storeResult(batch, envelope.mutationId, await applyMutation(batch, parseMutation(envelope)));
}

async function storeRejection(
  batch: BatchContext,
  envelope: MutationEnvelope,
  rejection: MutationRejection,
): Promise<MutationResult> {
  noteRejectedCreation(batch, envelope);

  return await storeResult(batch, envelope.mutationId, rejectedOutcome(rejection));
}

async function applyNewMutation(batch: BatchContext, envelope: MutationEnvelope): Promise<MutationResult> {
  try {
    return await inSavepoint(batch.trx, () => applyAndStore(batch, envelope));
  } catch (error) {
    if (error instanceof MutationConflict) {
      return newResult(envelope.mutationId, conflictOutcome(error));
    }

    if (error instanceof MutationRejection) {
      return await storeRejection(batch, envelope, error);
    }

    throw error;
  }
}

/**
 * Applies one mutation of a batch, or answers again the result stored when the group first received it.
 *
 * A new mutation runs in a savepoint of its own: it is validated with the schema of its type, applied by the service
 * of its type, and its result is stored with its writes. A rejected mutation rolls back to its savepoint, its log
 * numbers included, then its rejection is stored alone; a later mutation of the batch on the entity it would have
 * created is rejected with `invalid_reference`. A conflict writes nothing and is not stored, so that the client
 * can send the same mutation again on the version the conflict shows. An unexpected error rolls back the savepoint
 * and fails the batch.
 *
 * @param batch - Batch the mutation belongs to, whose transaction holds the group lock.
 * @param envelope - Mutation as the client sent it, whose identifier and type the route checked.
 * @returns The result of the mutation; `replayed` when the group already had it.
 */
export async function applyBatchMutation(batch: BatchContext, envelope: MutationEnvelope): Promise<MutationResult> {
  const stored = await findStoredResult(batch.trx, batch.groupId, envelope.mutationId);

  if (stored !== undefined) {
    if (stored.status === "rejected") {
      noteRejectedCreation(batch, envelope);
    }

    return {
      ...stored,
      replayed: true,
    };
  }

  return await applyNewMutation(batch, envelope);
}
