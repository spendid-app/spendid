import type { Transaction } from "kysely";
import type { Database } from "../db/schema";
import { readArchivedStates } from "../repositories/participant-reads";
import { MutationRejection } from "../utils/errors";

/**
 * Decides whether an expense may reference a participant, as a payer or in a share.
 *
 * An active participant is always accepted. An archived one is accepted only when the previous version of the
 * expense already holds it, so that editing an old expense keeps it; a new reference to it is refused. A participant
 * that the group no longer has, deleted or never created, is always refused.
 *
 * @param archived - Whether the participant is archived, `undefined` when the group has no such participant.
 * @param inPreviousVersion - Whether the previous version of the expense holds the participant, as a payer or in a
 *   share; `false` for a new expense.
 * @returns Whether the expense may reference the participant.
 */
export function mayReferenceParticipant(archived: boolean | undefined, inPreviousVersion: boolean): boolean {
  if (archived === undefined) {
    return false;
  }

  return !archived || inPreviousVersion;
}

/**
 * Checks that an expense may reference each of its participants, under {@link mayReferenceParticipant}.
 *
 * @param trx - Transaction, or savepoint, of the expense mutation.
 * @param groupId - Group of the expense.
 * @param participantIds - Participants of the new version of the expense, payers and shares.
 * @param previousParticipantIds - Participants of the previous version, payers and shares; empty for a creation.
 * @throws {MutationRejection} `invalid_reference` for the first participant the expense may not reference.
 */
export async function assertParticipantReferences(
  trx: Transaction<Database>,
  groupId: string,
  participantIds: readonly string[],
  previousParticipantIds: ReadonlySet<string>,
): Promise<void> {
  const archivedStates = await readArchivedStates(trx, groupId, participantIds);
  const refused = participantIds.find(
    (participantId) =>
      !mayReferenceParticipant(archivedStates.get(participantId), previousParticipantIds.has(participantId)),
  );

  if (refused !== undefined) {
    throw new MutationRejection(
      "invalid_reference",
      `The participant ${refused} is archived or deleted, so the expense cannot add it.`,
    );
  }
}
