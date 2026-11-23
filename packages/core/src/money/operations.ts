import { CurrencyMismatchError } from "./errors";
import { fromBigIntMinorUnits, type Money, toBigIntMinorUnits } from "./money";

/** Result of {@link compareMoney}: negative, zero or positive, like a sort comparator. */
export type Comparison = -1 | 0 | 1;

function assertSameCurrency(a: Money, b: Money): void {
  if (a.currency !== b.currency) {
    throw new CurrencyMismatchError(a.currency, b.currency);
  }
}

/**
 * Adds two amounts of the same currency.
 *
 * @returns `a + b`.
 * @throws {CurrencyMismatchError} If the currencies differ.
 * @throws {AmountOverflowError} If the result exceeds the cap.
 */
export function addMoney(a: Money, b: Money): Money {
  assertSameCurrency(a, b);

  return fromBigIntMinorUnits(toBigIntMinorUnits(a) + toBigIntMinorUnits(b), a.currency);
}

/**
 * Subtracts an amount from another of the same currency.
 *
 * @returns `a - b`.
 * @throws {CurrencyMismatchError} If the currencies differ.
 * @throws {AmountOverflowError} If the result exceeds the cap.
 */
export function subtractMoney(a: Money, b: Money): Money {
  assertSameCurrency(a, b);

  return fromBigIntMinorUnits(toBigIntMinorUnits(a) - toBigIntMinorUnits(b), a.currency);
}

/**
 * Negates an amount. The cap is symmetric, so the result is always valid; zero stays `0`.
 *
 * @returns `-a`.
 */
export function negateMoney(a: Money): Money {
  return fromBigIntMinorUnits(-toBigIntMinorUnits(a), a.currency);
}

/**
 * Sums a list of amounts of one currency.
 *
 * The running total is kept in `bigint`, so only the final result is checked against the cap, whatever the order of the
 * items.
 *
 * @param items - The amounts to add, possibly empty.
 * @param currency - ISO 4217 code of the result, required so that an empty list sums to zero.
 * @returns The total, `0` for an empty list.
 * @throws {CurrencyMismatchError} If an item is not in `currency`.
 * @throws {AmountOverflowError} If the total exceeds the cap.
 * @throws {UnknownCurrencyError} If the currency is not known.
 */
export function sumMoney(items: readonly Money[], currency: string): Money {
  let total = 0n;

  for (const item of items) {
    if (item.currency !== currency) {
      throw new CurrencyMismatchError(currency, item.currency);
    }

    total += toBigIntMinorUnits(item);
  }

  return fromBigIntMinorUnits(total, currency);
}

/**
 * Compares two amounts of the same currency; usable as an `Array.prototype.sort` comparator.
 *
 * @returns `-1` if `a < b`, `0` if they are equal, `1` if `a > b`.
 * @throws {CurrencyMismatchError} If the currencies differ.
 */
export function compareMoney(a: Money, b: Money): Comparison {
  assertSameCurrency(a, b);

  const left = toBigIntMinorUnits(a);
  const right = toBigIntMinorUnits(b);

  if (left < right) {
    return -1;
  }

  return left > right ? 1 : 0;
}

/**
 * Tells whether two amounts are equal.
 *
 * Unlike {@link compareMoney}, amounts of different currencies are simply not equal.
 *
 * @returns `true` if both the amount and the currency are equal.
 */
export function equalsMoney(a: Money, b: Money): boolean {
  return a.currency === b.currency && a.amount === b.amount;
}
