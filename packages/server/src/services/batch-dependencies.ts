import { creationTargetSchema } from "../models/mutations";
import type { MutationEnvelope } from "../models/mutations";
import { MutationRejection } from "../utils/errors";
import type { BatchContext } from "./batch-context";

/**
 * Remembers the entity whose creation a refused mutation asked for, so that later mutations on it are rejected too.
 *
 * A mutation is refused when the batch rejects it or answers it with a conflict, such as a possible duplicate: either
 * way the entity is not created. The creation is read from the envelope, so that a creation rejected for an invalid
 * payload counts as well.
 *
 * @param batch - Batch of the mutation.
 * @param envelope - Refused mutation, as the client sent it.
 */
export function noteRefusedCreation(batch: BatchContext, envelope: MutationEnvelope): void {
  const creation = creationTargetSchema.safeParse(envelope);

  if (creation.success) {
    batch.refusedCreations.add(creation.data.entityId);
  }
}

/**
 * Rejects a mutation on an entity that does not exist because the batch refused its creation.
 *
 * Changing or deleting it would otherwise be answered as if another client had deleted it, and the client would ask
 * its user about an entity that never existed on the server.
 *
 * @param batch - Batch of the mutation, whose transaction holds the group lock.
 * @param entityId - Entity of the mutation, which the group does not have.
 * @throws {MutationRejection} `invalid_reference` when a mutation of the batch asked to create the entity and was
 *   rejected or answered with a conflict.
 */
export function assertCreationNotRefused(batch: BatchContext, entityId: string): void {
  if (batch.refusedCreations.has(entityId)) {
    throw new MutationRejection(
      "invalid_reference",
      `The entity ${entityId} does not exist: the batch did not apply the mutation that created it.`,
    );
  }
}
