import type { Money } from "../money/money";

/**
 * Input of one participant of a split, as sent by a client.
 *
 * The `ShareInput` of the API, with the amount as a {@link Money}. Only the field of the split method is read; the
 * other fields are ignored.
 */
export interface ShareInput {
  /** Identifier of the participant: a UUID in lowercase canonical form. */
  readonly participantId: string;
  /** `shares` method: integer weight from 1 to 1000. */
  readonly weight?: number;
  /** `percentages` method: integer number of basis points from 1 to 10,000. */
  readonly basisPoints?: number;
  /** `amounts` method: the amount owed by the participant, zero or positive. */
  readonly amount?: Money;
}

/** Share owed by one participant, as computed by `computeShares`. */
export interface ParticipantShare {
  /** Identifier of the participant, as given in its {@link ShareInput}. */
  readonly participantId: string;
  /** Amount owed, in the currency of the total, zero or positive. */
  readonly share: Money;
}
