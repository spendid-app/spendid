import { getCurrencyExponent } from "../money/currencies";
import { CurrencyMismatchError } from "../money/errors";
import { MAX_AMOUNT_MINOR_UNITS } from "../money/limits";
import { type Money, toBigIntMinorUnits } from "../money/money";
import {
  AmountsSumMismatchError,
  BasisPointsOutOfRangeError,
  DuplicateParticipantError,
  InvalidParticipantIdError,
  InvalidTotalError,
  MissingShareValueError,
  NegativeShareAmountError,
  NoParticipantsError,
  PercentagesSumMismatchError,
  UnknownSplitMethodError,
  WeightOutOfRangeError,
} from "./errors";
import type { ParticipantValue } from "./largest-remainder";
import { BASIS_POINTS_BOUNDS, type Bounds, PERCENTAGES_TOTAL_BASIS_POINTS, SHARE_WEIGHT_BOUNDS } from "./limits";
import { isCanonicalParticipantId } from "./participants";
import { SPLIT_METHODS, type ShareInput, type SplitMethod } from "./types";

/**
 * Reads the total of a split.
 *
 * @param total - The total to split.
 * @returns Its number of minor units, from 1 to the amount cap.
 * @throws {UnknownCurrencyError} If the currency is not known.
 * @throws {InvalidAmountError} If the amount is not a safe integer.
 * @throws {InvalidTotalError} If the amount is not strictly positive or exceeds the cap.
 */
export function readTotal(total: Money): bigint {
  getCurrencyExponent(total.currency);

  const units = toBigIntMinorUnits(total);

  if (units <= 0n || units > BigInt(MAX_AMOUNT_MINOR_UNITS)) {
    throw new InvalidTotalError(units, MAX_AMOUNT_MINOR_UNITS);
  }

  return units;
}

/**
 * Checks that a split method is known, for callers that bypass the type system.
 *
 * @param method - The method to check.
 * @throws {UnknownSplitMethodError} If it is not one of {@link SPLIT_METHODS}.
 */
export function assertKnownMethod(method: SplitMethod): void {
  if (!SPLIT_METHODS.includes(method)) {
    throw new UnknownSplitMethodError(String(method), SPLIT_METHODS);
  }
}

function requireValue<T>(value: T | undefined, participantId: string, field: string, method: SplitMethod): T {
  if (value === undefined) {
    throw new MissingShareValueError(participantId, field, method);
  }

  return value;
}

function isIntegerWithin(value: number, bounds: Bounds): boolean {
  return Number.isInteger(value) && value >= bounds.min && value <= bounds.max;
}

function readValue(method: SplitMethod, input: ShareInput, currency: string): bigint {
  const { participantId } = input;

  switch (method) {
    case "even": {
      return 1n;
    }

    case "shares": {
      const weight = requireValue(input.weight, participantId, "weight", method);

      if (!isIntegerWithin(weight, SHARE_WEIGHT_BOUNDS)) {
        throw new WeightOutOfRangeError(participantId, weight, SHARE_WEIGHT_BOUNDS);
      }

      return BigInt(weight);
    }

    case "percentages": {
      const basisPoints = requireValue(input.basisPoints, participantId, "basisPoints", method);

      if (!isIntegerWithin(basisPoints, BASIS_POINTS_BOUNDS)) {
        throw new BasisPointsOutOfRangeError(participantId, basisPoints, BASIS_POINTS_BOUNDS);
      }

      return BigInt(basisPoints);
    }

    case "amounts": {
      const amount = requireValue(input.amount, participantId, "amount", method);

      if (amount.currency !== currency) {
        throw new CurrencyMismatchError(currency, amount.currency);
      }

      const units = toBigIntMinorUnits(amount);

      if (units < 0n) {
        throw new NegativeShareAmountError(participantId, units);
      }

      return units;
    }
  }
}

function sumValues(values: readonly ParticipantValue[]): bigint {
  let sum = 0n;

  for (const entry of values) {
    sum += entry.value;
  }

  return sum;
}

/**
 * Reads the inputs of a split and returns the integer value of each participant.
 *
 * The value is 1 in the `even` method, else the weight, the basis points, or the amount in minor units. Checks run in
 * this order and stop at the first failure: at least one input; then, input by input, the identifier (canonical form,
 * not seen before) and the field of the method; then the sum of the basis points or of the amounts.
 *
 * @param total - The total of the split, in minor units, already checked by {@link readTotal}.
 * @param currency - The currency of the total.
 * @param method - A known split method.
 * @param inputs - The inputs of the participants.
 * @returns One value per input, in input order.
 * @throws {SplitError} If an input breaks a rule of the method (see the error classes).
 * @throws {CurrencyMismatchError} If an amount is not in the currency of the total.
 * @throws {InvalidAmountError} If an amount is not a safe integer.
 */
export function readParticipantValues(
  total: bigint,
  currency: string,
  method: SplitMethod,
  inputs: readonly ShareInput[],
): ParticipantValue[] {
  if (inputs.length === 0) {
    throw new NoParticipantsError();
  }

  const seen = new Set<string>();
  const values: ParticipantValue[] = [];

  for (const input of inputs) {
    const { participantId } = input;

    if (!isCanonicalParticipantId(participantId)) {
      throw new InvalidParticipantIdError(participantId);
    }

    if (seen.has(participantId)) {
      throw new DuplicateParticipantError(participantId);
    }

    seen.add(participantId);
    values.push({
      participantId,
      value: readValue(method, input, currency),
    });
  }

  const sum = sumValues(values);

  if (method === "percentages" && sum !== BigInt(PERCENTAGES_TOTAL_BASIS_POINTS)) {
    throw new PercentagesSumMismatchError(sum, PERCENTAGES_TOTAL_BASIS_POINTS);
  }

  if (method === "amounts" && sum !== total) {
    throw new AmountsSumMismatchError(sum, total);
  }

  return values;
}
