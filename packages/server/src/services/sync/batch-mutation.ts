import { inSavepoint, LostSavepointError } from "../../db/transaction";
import type { MutationOutcome, MutationResult, StoredMutation } from "../../models/mutation-results";
import { mutationSchema } from "../../models/mutations";
import type { Mutation, MutationEnvelope } from "../../models/mutations";
import { findStoredMutation, insertStoredMutation } from "../../repositories/applied-mutations";
import { canonicalJson } from "../../utils/canonical-json";
import { MutationRejection } from "../../utils/errors";
import { createLogger } from "../../utils/logger";
import { isNestedDeeperThan } from "../../utils/nesting";
import { findNulCharacter } from "../../utils/nul-characters";
import type { BatchContext } from "./batch-context";
import { noteRefusedCreation } from "./batch-dependencies";
import { conflictOutcome, MutationConflict } from "./mutation-conflicts";
import { applyMutation } from "./mutation-dispatch";
import { rejectedOutcome } from "./mutation-outcomes";

const log = createLogger("sync");

/** Algorithm of the digest that tells a mutation sent again from another one under the same mutationId. */
const REQUEST_DIGEST_ALGORITHM = "sha256";

/**
 * Levels of arrays and objects that a mutation may nest, its envelope included.
 *
 * Far above those of a real one (4, down to a share of an expense), so that a later client may nest its fields deeper.
 */
export const MAX_MUTATION_DEPTH = 32;

/** Digest of a mutation as the client sent it, the same whatever the order of its fields. */
export function requestDigestOf(envelope: MutationEnvelope): string {
  return new Bun.CryptoHasher(REQUEST_DIGEST_ALGORITHM).update(canonicalJson(envelope)).digest("hex");
}

function newResult(mutationId: string, outcome: MutationOutcome): MutationResult {
  return { mutationId, ...outcome, replayed: false };
}

/**
 * Reads the payload of a mutation with the schema of its type.
 *
 * The route checked only the envelope, so that an invalid payload is rejected here, alone.
 *
 * @throws {MutationRejection} `invalid_mutation` for an unknown type, a payload its schema refuses, or a text that
 * holds a NUL character.
 */
function parseMutation(envelope: MutationEnvelope): Mutation {
  const parsed = mutationSchema.safeParse(envelope);

  if (!parsed.success) {
    throw new MutationRejection("invalid_mutation", "The mutation has an unknown type or does not match its schema.");
  }

  if (findNulCharacter(parsed.data) !== undefined) {
    throw new MutationRejection("invalid_mutation", "A text of the mutation holds a NUL character.");
  }

  return parsed.data;
}

/** Stores the result of a new mutation, to answer it again when the mutation comes back, and returns it. */
async function storeResult(
  batch: BatchContext,
  envelope: MutationEnvelope,
  outcome: MutationOutcome,
): Promise<MutationResult> {
  await insertStoredMutation(
    batch.trx,
    batch.groupId,
    { result: { mutationId: envelope.mutationId, ...outcome }, requestDigest: requestDigestOf(envelope) },
    batch.log.now,
  );

  return newResult(envelope.mutationId, outcome);
}

/** Validates and applies a new mutation, then stores its result with its writes, in the savepoint of the caller. */
async function applyAndStore(batch: BatchContext, envelope: MutationEnvelope): Promise<MutationResult> {
  return await storeResult(batch, envelope, await applyMutation(batch, parseMutation(envelope)));
}

async function storeRejection(
  batch: BatchContext,
  envelope: MutationEnvelope,
  rejection: MutationRejection,
): Promise<MutationResult> {
  noteRefusedCreation(batch, envelope);

  return await storeResult(batch, envelope, rejectedOutcome(rejection));
}

async function applyNewMutation(batch: BatchContext, envelope: MutationEnvelope): Promise<MutationResult> {
  try {
    return await inSavepoint(batch.trx, () => applyAndStore(batch, envelope));
  } catch (error) {
    if (error instanceof LostSavepointError) {
      throw error.cause;
    }

    if (error instanceof MutationConflict) {
      log.debug("A mutation conflicts with the current version of its entity.", {
        groupId: batch.groupId,
        mutationId: envelope.mutationId,
        type: envelope.type,
      });
      noteRefusedCreation(batch, envelope);

      return newResult(envelope.mutationId, conflictOutcome(error));
    }

    if (error instanceof MutationRejection) {
      log.debug("A mutation is rejected by a rule.", {
        groupId: batch.groupId,
        mutationId: envelope.mutationId,
        type: envelope.type,
        code: error.code,
      });

      return await storeRejection(batch, envelope, error);
    }

    throw error;
  }
}

/** Rejects a mutation nested too deep, without storing anything: its digest is never computed. */
function rejectDeepMutation(batch: BatchContext, envelope: MutationEnvelope): MutationResult {
  log.debug("A mutation is nested too deep.", {
    groupId: batch.groupId,
    mutationId: envelope.mutationId,
    type: envelope.type,
  });
  noteRefusedCreation(batch, envelope);

  return newResult(
    envelope.mutationId,
    rejectedOutcome(
      new MutationRejection("invalid_mutation", `The mutation is nested deeper than ${MAX_MUTATION_DEPTH} levels.`),
    ),
  );
}

/**
 * Applies one mutation of a batch, or answers again the result stored when the group first received it.
 *
 * A new mutation runs in a savepoint of its own: it is validated with the schema of its type, applied by the service
 * of its type, and its result is stored with its writes. A rejected mutation rolls back to its savepoint, its log
 * numbers included, then its rejection is stored alone. A conflict writes nothing and is not stored, so that the
 * client can send the same mutation again on the version the conflict shows. After either, a later mutation of the
 * batch on the entity it would have created is rejected with `invalid_reference`. An unexpected error rolls back the
 * savepoint and fails the batch. A mutation nested deeper than {@link MAX_MUTATION_DEPTH} is rejected before all this.
 *
 * @param envelope - Mutation as the client sent it, whose identifier and type the route checked.
 * @returns The result of the mutation; `replayed` when the group already had it.
 */
export async function applyBatchMutation(batch: BatchContext, envelope: MutationEnvelope): Promise<MutationResult> {
  if (isNestedDeeperThan(envelope, MAX_MUTATION_DEPTH)) {
    return rejectDeepMutation(batch, envelope);
  }

  const stored = await findStoredMutation(batch.trx, batch.groupId, envelope.mutationId);

  if (stored === undefined) {
    return await applyNewMutation(batch, envelope);
  }

  return answerStoredMutation(batch, envelope, stored);
}

/**
 * Answers a mutation whose mutationId the group already stored a result for.
 *
 * The same mutation sent again gets its stored result, replayed. Another mutation sent under that mutationId is a bug
 * of its client: it is rejected with `invalid_mutation`, without storing anything, and the stored result stays the one
 * of the first mutation.
 */
function answerStoredMutation(batch: BatchContext, envelope: MutationEnvelope, stored: StoredMutation): MutationResult {
  if (stored.requestDigest !== requestDigestOf(envelope)) {
    log.debug("A mutation reuses the mutationId of another mutation of the group.", {
      groupId: batch.groupId,
      mutationId: envelope.mutationId,
      type: envelope.type,
    });
    noteRefusedCreation(batch, envelope);

    return newResult(
      envelope.mutationId,
      rejectedOutcome(
        new MutationRejection("invalid_mutation", "The mutationId was already used for another mutation of the group."),
      ),
    );
  }

  if (stored.result.status === "rejected") {
    noteRefusedCreation(batch, envelope);
  }

  log.debug("A mutation is answered again with its stored result.", {
    groupId: batch.groupId,
    mutationId: envelope.mutationId,
    status: stored.result.status,
  });

  return { ...stored.result, replayed: true };
}
