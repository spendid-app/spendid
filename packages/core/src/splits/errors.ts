import type { Bounds } from "./limits";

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
 * Base class of every error raised by the split module because of its inputs, carrying a stable
 * {@link code}. A currency mismatch is a `CurrencyMismatchError` of the money module.
 */
export abstract class SplitError extends Error {
  /** Stable code of the error, independent of the message wording. */
  abstract readonly code: SplitErrorCode;
}

/** Raised when the total to split is not strictly positive or exceeds the amount cap. */
export class InvalidTotalError extends SplitError {
  override readonly name = "InvalidTotalError";
  readonly code = SPLIT_ERROR_CODES.invalidTotal;

  /**
   * @param total - The rejected total, in minor units.
   * @param cap - The amount cap, in minor units.
   */
  constructor(total: bigint, cap: number) {
    super(`The total ${total} is not a positive amount of at most ${cap} minor units.`);
  }
}

/** Raised when the split method is not one of the known methods. */
export class UnknownSplitMethodError extends SplitError {
  override readonly name = "UnknownSplitMethodError";
  readonly code = SPLIT_ERROR_CODES.unknownMethod;

  /**
   * @param method - The rejected method.
   * @param known - The known methods.
   */
  constructor(method: string, known: readonly string[]) {
    super(`The split method "${method}" is not one of ${known.join(", ")}.`);
  }
}

/** Raised when a split has no participant. */
export class NoParticipantsError extends SplitError {
  override readonly name = "NoParticipantsError";
  readonly code = SPLIT_ERROR_CODES.noParticipants;

  constructor() {
    super("A split needs at least one participant.");
  }
}

/** Raised when a participant identifier is not a UUID in lowercase canonical form. */
export class InvalidParticipantIdError extends SplitError {
  override readonly name = "InvalidParticipantIdError";
  readonly code = SPLIT_ERROR_CODES.invalidParticipantId;

  /** @param participantId - The rejected identifier. */
  constructor(participantId: string) {
    super(`The participant identifier "${participantId}" is not a lowercase canonical UUID.`);
  }
}

/** Raised when a participant appears more than once in a split. */
export class DuplicateParticipantError extends SplitError {
  override readonly name = "DuplicateParticipantError";
  readonly code = SPLIT_ERROR_CODES.duplicateParticipant;

  /** @param participantId - The repeated identifier. */
  constructor(participantId: string) {
    super(`The participant "${participantId}" appears more than once in the split.`);
  }
}

/** Raised when a participant lacks the field required by the split method. */
export class MissingShareValueError extends SplitError {
  override readonly name = "MissingShareValueError";
  readonly code = SPLIT_ERROR_CODES.missingValue;

  /**
   * @param participantId - The participant without a value.
   * @param field - The missing field, for example `"weight"`.
   * @param method - The split method that requires it.
   */
  constructor(participantId: string, field: string, method: string) {
    super(
      `The participant "${participantId}" has no ${field}, required by the ${method} split method.`,
    );
  }
}

/** Raised when a weight of the `shares` method is not an integer within its bounds. */
export class WeightOutOfRangeError extends SplitError {
  override readonly name = "WeightOutOfRangeError";
  readonly code = SPLIT_ERROR_CODES.weightOutOfRange;

  /**
   * @param participantId - The participant of the weight.
   * @param weight - The rejected weight.
   * @param bounds - The allowed range.
   */
  constructor(participantId: string, weight: number, bounds: Bounds) {
    super(
      `The weight ${weight} of the participant "${participantId}" is not an integer from ${bounds.min} to ${bounds.max}.`,
    );
  }
}

/** Raised when the basis points of the `percentages` method are not an integer within bounds. */
export class BasisPointsOutOfRangeError extends SplitError {
  override readonly name = "BasisPointsOutOfRangeError";
  readonly code = SPLIT_ERROR_CODES.basisPointsOutOfRange;

  /**
   * @param participantId - The participant of the basis points.
   * @param basisPoints - The rejected basis points.
   * @param bounds - The allowed range.
   */
  constructor(participantId: string, basisPoints: number, bounds: Bounds) {
    super(
      `The basis points ${basisPoints} of the participant "${participantId}" are not an integer from ${bounds.min} to ${bounds.max}.`,
    );
  }
}

/** Raised when an amount of the `amounts` method is negative. */
export class NegativeShareAmountError extends SplitError {
  override readonly name = "NegativeShareAmountError";
  readonly code = SPLIT_ERROR_CODES.negativeAmount;

  /**
   * @param participantId - The participant of the amount.
   * @param amount - The rejected amount, in minor units.
   */
  constructor(participantId: string, amount: bigint) {
    super(`The amount ${amount} of the participant "${participantId}" is negative.`);
  }
}

/** Raised when the basis points of a `percentages` split do not sum to 10,000. */
export class PercentagesSumMismatchError extends SplitError {
  override readonly name = "PercentagesSumMismatchError";
  readonly code = SPLIT_ERROR_CODES.percentagesSumMismatch;

  /**
   * @param sum - The sum of the basis points.
   * @param expected - The required sum.
   */
  constructor(sum: bigint, expected: number) {
    super(`The basis points sum to ${sum} instead of ${expected}.`);
  }
}

/** Raised when the amounts of an `amounts` split do not sum to the total. */
export class AmountsSumMismatchError extends SplitError {
  override readonly name = "AmountsSumMismatchError";
  readonly code = SPLIT_ERROR_CODES.amountsSumMismatch;

  /**
   * @param sum - The sum of the amounts, in minor units.
   * @param total - The total of the split, in minor units.
   */
  constructor(sum: bigint, total: bigint) {
    super(`The amounts sum to ${sum} minor units instead of the total of ${total}.`);
  }
}
