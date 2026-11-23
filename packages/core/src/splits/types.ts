import type { Money } from "../money/money";

/**
 * Split methods of an expense ("Splitting" in `docs/dev/plan/functional.md`,
 * `expenses.split_method` in `schema.sql`).
 *
 * TODO(#18): import this list from `@spendid/shared` once the package exports it.
 */
export const SPLIT_METHODS = Object.freeze(["even", "shares", "amounts", "percentages"] as const);

/**
 * Split method of an expense, one of {@link SPLIT_METHODS}:
 *
 * - `even`: every participant weighs the same;
 * - `shares`: integer weights;
 * - `percentages`: basis points that sum to 10,000;
 * - `amounts`: the amount of each participant is given and their sum equals the total.
 */
export type SplitMethod = (typeof SPLIT_METHODS)[number];

/**
 * Input of one participant of a split, as sent by a client (`ShareInput` in
 * `docs/dev/plan/openapi.yaml`, with the amount as a {@link Money}). Only the field of the split
 * method is read; the other fields are ignored.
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
