import type { Bounds } from "@spendid/shared";

/** Stable codes of the split errors, safe to compare, log or send to a client. */
export const SPLIT_ERROR_CODES = {
  invalidTotal: "split.invalid_total",
  unknownMethod: "split.unknown_method",
  noParticipants: "split.no_participants",
  invalidParticipantId: "split.invalid_participant_id",
  duplicateParticipant: "split.duplicate_participant",
  missingValue: "split.missing_value",
  weightOutOfRange: "split.weight_out_of_range",
  basisPointsOutOfRange: "split.basis_points_out_of_range",
  negativeAmount: "split.negative_amount",
  percentagesSumMismatch: "split.percentages_sum_mismatch",
  amountsSumMismatch: "split.amounts_sum_mismatch",
} as const;

/** Stable code of a {@link SplitError}, one of the values of {@link SPLIT_ERROR_CODES}. */
export type SplitErrorCode = (typeof SPLIT_ERROR_CODES)[keyof typeof SPLIT_ERROR_CODES];

/**
 * Error raised by the split module because of its inputs, carrying a stable {@link code}.
 *
 * Its message is a full sentence.
 * A currency mismatch is a `MoneyError` of the money module.
 */
export class SplitError extends Error {
  override readonly name = "SplitError";

  /**
   * @param code - Stable code of the error, independent of the message wording.
   * @param message - Full sentence explaining the error.
   */
  constructor(
    readonly code: SplitErrorCode,
    message: string,
  ) {
    super(message);
  }
}

/**
 * Builds the error raised when the total to split is not strictly positive or exceeds the amount cap.
 *
 * @param total - The rejected total, in minor units.
 * @param cap - The amount cap, in minor units.
 */
export function invalidTotalError(total: bigint, cap: number): SplitError {
  return new SplitError(
    SPLIT_ERROR_CODES.invalidTotal,
    `The total ${total} is not a positive amount of at most ${cap} minor units.`,
  );
}

/** Builds the error raised when the split method is not one of the known methods. */
export function unknownSplitMethodError(method: string, known: readonly string[]): SplitError {
  return new SplitError(
    SPLIT_ERROR_CODES.unknownMethod,
    `The split method "${method}" is not one of ${known.join(", ")}.`,
  );
}

/** Builds the error raised when a split has no participant. */
export function noParticipantsError(): SplitError {
  return new SplitError(SPLIT_ERROR_CODES.noParticipants, "A split needs at least one participant.");
}

/** Builds the error raised when a participant identifier is not a UUID in lowercase canonical form. */
export function invalidParticipantIdError(participantId: string): SplitError {
  return new SplitError(
    SPLIT_ERROR_CODES.invalidParticipantId,
    `The participant identifier "${participantId}" is not a lowercase canonical UUID.`,
  );
}

/** Builds the error raised when a participant appears more than once in a split. */
export function duplicateParticipantError(participantId: string): SplitError {
  return new SplitError(
    SPLIT_ERROR_CODES.duplicateParticipant,
    `The participant "${participantId}" appears more than once in the split.`,
  );
}

/**
 * Builds the error raised when a participant lacks the field required by the split method.
 *
 * @param field - The missing field, for example `"weight"`.
 * @param method - The split method that requires it.
 */
export function missingShareValueError(participantId: string, field: string, method: string): SplitError {
  return new SplitError(
    SPLIT_ERROR_CODES.missingValue,
    `The participant "${participantId}" has no ${field}, required by the ${method} split method.`,
  );
}

/** Builds the error raised when a weight of the `shares` method is not an integer within its bounds. */
export function weightOutOfRangeError(participantId: string, weight: number, bounds: Bounds): SplitError {
  return new SplitError(
    SPLIT_ERROR_CODES.weightOutOfRange,
    `The weight ${weight} of the participant "${participantId}" is not an integer from ${bounds.min} to ${bounds.max}.`,
  );
}

/** Builds the error raised when the basis points of the `percentages` method are not an integer within bounds. */
export function basisPointsOutOfRangeError(participantId: string, basisPoints: number, bounds: Bounds): SplitError {
  return new SplitError(
    SPLIT_ERROR_CODES.basisPointsOutOfRange,
    `The basis points ${basisPoints} of the participant "${participantId}" are not an integer from ${bounds.min} to ${bounds.max}.`,
  );
}

/**
 * Builds the error raised when an amount of the `amounts` method is negative.
 *
 * @param amount - The rejected amount, in minor units.
 */
export function negativeShareAmountError(participantId: string, amount: bigint): SplitError {
  return new SplitError(
    SPLIT_ERROR_CODES.negativeAmount,
    `The amount ${amount} of the participant "${participantId}" is negative.`,
  );
}

/** Builds the error raised when the basis points of a `percentages` split do not sum to 10,000. */
export function percentagesSumMismatchError(sum: bigint, expected: number): SplitError {
  return new SplitError(
    SPLIT_ERROR_CODES.percentagesSumMismatch,
    `The basis points sum to ${sum} instead of ${expected}.`,
  );
}

/**
 * Builds the error raised when the amounts of an `amounts` split do not sum to the total.
 *
 * @param sum - The sum of the amounts, in minor units.
 * @param total - The total of the split, in minor units.
 */
export function amountsSumMismatchError(sum: bigint, total: bigint): SplitError {
  return new SplitError(
    SPLIT_ERROR_CODES.amountsSumMismatch,
    `The amounts sum to ${sum} minor units instead of the total of ${total}.`,
  );
}
