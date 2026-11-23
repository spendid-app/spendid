import { getCurrencyExponent } from "./currencies";
import { AmountOverflowError, InvalidAmountError } from "./errors";
import { MAX_AMOUNT_MINOR_UNITS } from "./limits";

/**
 * An amount of money: an integer number of minor units (cents for EUR, yen for JPY) in one
 * ISO 4217 currency. Values are frozen; operations return new values.
 *
 * Always build a `Money` through {@link fromMinorUnits} or `parseMoney`, which guarantee that
 * `amount` is a safe integer within ±{@link MAX_AMOUNT_MINOR_UNITS} and that `currency` is known.
 */
export interface Money {
  /** Integer number of minor units, negative for a debt, never `-0`. */
  readonly amount: number;
  /** ISO 4217 code of the currency, for example `"EUR"`. */
  readonly currency: string;
}

/**
 * Builds a {@link Money} from an amount already expressed as a `bigint` number of minor units.
 *
 * @param amount - Number of minor units.
 * @param currency - ISO 4217 code.
 * @returns The frozen value.
 * @throws {AmountOverflowError} If `|amount|` exceeds {@link MAX_AMOUNT_MINOR_UNITS}.
 * @throws {UnknownCurrencyError} If the currency is not known.
 */
export function fromBigIntMinorUnits(amount: bigint, currency: string): Money {
  getCurrencyExponent(currency);

  const cap = BigInt(MAX_AMOUNT_MINOR_UNITS);

  if (amount > cap || amount < -cap) {
    throw new AmountOverflowError(amount, MAX_AMOUNT_MINOR_UNITS);
  }

  return Object.freeze({ amount: Number(amount), currency });
}

/**
 * Builds a {@link Money} from an integer number of minor units, for example
 * `fromMinorUnits(1050, "EUR")` for 10.50 EUR.
 *
 * @param amount - Integer number of minor units; `-0` is stored as `0`.
 * @param currency - ISO 4217 code.
 * @returns The frozen value.
 * @throws {InvalidAmountError} If `amount` is not a safe integer.
 * @throws {AmountOverflowError} If `|amount|` exceeds {@link MAX_AMOUNT_MINOR_UNITS}.
 * @throws {UnknownCurrencyError} If the currency is not known.
 */
export function fromMinorUnits(amount: number, currency: string): Money {
  if (!Number.isSafeInteger(amount)) {
    throw new InvalidAmountError(
      `The amount ${amount} is not a safe integer number of minor units.`,
    );
  }

  return fromBigIntMinorUnits(BigInt(amount), currency);
}

/**
 * Returns the amount of a {@link Money} as a `bigint`, for computations whose intermediate
 * results may exceed 2^53 (for example `total × weight` before a division).
 *
 * @param money - The value to convert.
 * @returns The number of minor units.
 * @throws {InvalidAmountError} If the value was not built by this module and its amount is not a
 * safe integer.
 */
export function toBigIntMinorUnits(money: Money): bigint {
  if (!Number.isSafeInteger(money.amount)) {
    throw new InvalidAmountError(
      `The amount ${money.amount} is not a safe integer number of minor units.`,
    );
  }

  return BigInt(money.amount);
}
