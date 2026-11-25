import { MAX_AMOUNT_MINOR } from "@spendid/shared";

import { RuleViolation } from "./fixtures";

/**
 * Currencies the oracle knows, from the platform rather than from the table of `core`.
 *
 * The platform list also holds historic and special codes that `core` rejects, so a fixture tests an unknown currency
 * with a code that is in neither list.
 */
const KNOWN_CURRENCIES: ReadonlySet<string> = new Set(Intl.supportedValuesOf("currency"));

const AMOUNT_CAP = BigInt(MAX_AMOUNT_MINOR);

/**
 * Checks that a currency is known.
 *
 * @throws {RuleViolation} `money.unknown_currency` otherwise.
 */
export function assertKnownCurrency(currency: string): void {
  if (!KNOWN_CURRENCIES.has(currency)) {
    throw new RuleViolation("money.unknown_currency");
  }
}

/**
 * Reads an amount of a case as a runner builds it: a money value of a known currency, within the cap in absolute value.
 *
 * @param amount - Minor units, as a decimal string.
 * @param currency - The currency of the amount.
 * @returns The minor units.
 * @throws {RuleViolation} `money.unknown_currency` or `money.amount_overflow`.
 */
export function buildAmount(amount: string, currency: string): bigint {
  assertKnownCurrency(currency);

  const units = BigInt(amount);

  if (units > AMOUNT_CAP || -units > AMOUNT_CAP) {
    throw new RuleViolation("money.amount_overflow");
  }

  return units;
}

/**
 * Checks that the total of an expense is from 1 minor unit to the cap.
 *
 * @throws {RuleViolation} `split.invalid_total` otherwise.
 */
export function assertValidTotal(total: bigint): void {
  if (total < 1n || total > AMOUNT_CAP) {
    throw new RuleViolation("split.invalid_total");
  }
}
