import type { Transaction } from "kysely";
import type { Database } from "../../db/schema";
import { readClaimState } from "../../repositories/participant-reads";
import { ApiError } from "../../utils/errors";

/**
 * Checks, under the group lock that the caller holds, that an account may be linked to a participant of the group.
 *
 * @throws {ApiError} `invalid_request` for a participant of another group, `participant_taken` for an archived one or
 *   one linked to an account.
 */
export async function assertClaimable(
  trx: Transaction<Database>,
  groupId: string,
  participantId: string,
): Promise<void> {
  const state = await readClaimState(trx, groupId, participantId);

  if (state === undefined) {
    throw new ApiError("invalid_request", "The participant does not belong to the group.");
  }

  if (state.archived || state.linked) {
    throw new ApiError("participant_taken", "The participant is already linked to another account.");
  }
}
