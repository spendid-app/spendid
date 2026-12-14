import { unknownCurrencyError } from "./errors";

/**
 * ISO 4217 currency codes in use, mapped to their exponent: 0 for JPY, 2 for EUR, 3 for KWD, 4 for CLF.
 *
 * The exponent is the number of digits after the decimal point in the minor unit.
 *
 * Source: ISO 4217 list one (current currency and funds), published by the SIX Group as
 * maintenance agency, edition of 2026-09-17, retrieved on 2026-11-23 from
 * https://www.six-group.com/en/products-services/financial-information/data-standards.html.
 * Codes without a minor unit in that list ("N.A.": precious metals, XDR, XTS, XXX…) are left out
 * because they cannot be expressed in integer minor units. `packages/fixtures/currencies.json` holds the same table
 * for `core_dart`, and a test fails when the two differ. `bun run check:currencies` compares that file with the
 * published list and runs weekly in CI.
 */
const CURRENCY_EXPONENTS: ReadonlyMap<string, number> = new Map([
  ["AED", 2],
  ["AFN", 2],
  ["ALL", 2],
  ["AMD", 2],
  ["AOA", 2],
  ["ARS", 2],
  ["AUD", 2],
  ["AWG", 2],
  ["AZN", 2],
  ["BAM", 2],
  ["BBD", 2],
  ["BDT", 2],
  ["BHD", 3],
  ["BIF", 0],
  ["BMD", 2],
  ["BND", 2],
  ["BOB", 2],
  ["BOV", 2],
  ["BRL", 2],
  ["BSD", 2],
  ["BTN", 2],
  ["BWP", 2],
  ["BYN", 2],
  ["BZD", 2],
  ["CAD", 2],
  ["CDF", 2],
  ["CHE", 2],
  ["CHF", 2],
  ["CHW", 2],
  ["CLF", 4],
  ["CLP", 0],
  ["CNY", 2],
  ["COP", 2],
  ["COU", 2],
  ["CRC", 2],
  ["CUP", 2],
  ["CVE", 2],
  ["CZK", 2],
  ["DJF", 0],
  ["DKK", 2],
  ["DOP", 2],
  ["DZD", 2],
  ["EGP", 2],
  ["ERN", 2],
  ["ETB", 2],
  ["EUR", 2],
  ["FJD", 2],
  ["FKP", 2],
  ["GBP", 2],
  ["GEL", 2],
  ["GHS", 2],
  ["GIP", 2],
  ["GMD", 2],
  ["GNF", 0],
  ["GTQ", 2],
  ["GYD", 2],
  ["HKD", 2],
  ["HNL", 2],
  ["HTG", 2],
  ["HUF", 2],
  ["IDR", 2],
  ["ILS", 2],
  ["INR", 2],
  ["IQD", 3],
  ["IRR", 2],
  ["ISK", 0],
  ["JMD", 2],
  ["JOD", 3],
  ["JPY", 0],
  ["KES", 2],
  ["KGS", 2],
  ["KHR", 2],
  ["KMF", 0],
  ["KPW", 2],
  ["KRW", 0],
  ["KWD", 3],
  ["KYD", 2],
  ["KZT", 2],
  ["LAK", 2],
  ["LBP", 2],
  ["LKR", 2],
  ["LRD", 2],
  ["LSL", 2],
  ["LYD", 3],
  ["MAD", 2],
  ["MDL", 2],
  ["MGA", 2],
  ["MKD", 2],
  ["MMK", 2],
  ["MNT", 2],
  ["MOP", 2],
  ["MRU", 2],
  ["MUR", 2],
  ["MVR", 2],
  ["MWK", 2],
  ["MXN", 2],
  ["MXV", 2],
  ["MYR", 2],
  ["MZN", 2],
  ["NAD", 2],
  ["NGN", 2],
  ["NIO", 2],
  ["NOK", 2],
  ["NPR", 2],
  ["NZD", 2],
  ["OMR", 3],
  ["PAB", 2],
  ["PEN", 2],
  ["PGK", 2],
  ["PHP", 2],
  ["PKR", 2],
  ["PLN", 2],
  ["PYG", 0],
  ["QAR", 2],
  ["RON", 2],
  ["RSD", 2],
  ["RUB", 2],
  ["RWF", 0],
  ["SAR", 2],
  ["SBD", 2],
  ["SCR", 2],
  ["SDG", 2],
  ["SEK", 2],
  ["SGD", 2],
  ["SHP", 2],
  ["SLE", 2],
  ["SOS", 2],
  ["SRD", 2],
  ["SSP", 2],
  ["STN", 2],
  ["SVC", 2],
  ["SYP", 2],
  ["SZL", 2],
  ["THB", 2],
  ["TJS", 2],
  ["TMT", 2],
  ["TND", 3],
  ["TOP", 2],
  ["TRY", 2],
  ["TTD", 2],
  ["TWD", 2],
  ["TZS", 2],
  ["UAH", 2],
  ["UGX", 0],
  ["USD", 2],
  ["USN", 2],
  ["UYI", 0],
  ["UYU", 2],
  ["UYW", 4],
  ["UZS", 2],
  ["VED", 2],
  ["VES", 2],
  ["VND", 0],
  ["VUV", 0],
  ["WST", 2],
  ["XAD", 2],
  ["XAF", 0],
  ["XCD", 2],
  ["XCG", 2],
  ["XOF", 0],
  ["XPF", 0],
  ["YER", 2],
  ["ZAR", 2],
  ["ZMW", 2],
  ["ZWG", 2],
]);

/**
 * Codes that ISO 4217 withdrew, mapped to their exponent.
 *
 * Groups already in one of them keep working, no new group takes one. A withdrawn code moves here from the table of the
 * codes in use and is never removed, since stored amounts can only be read with its exponent.
 */
export const WITHDRAWN_CURRENCY_EXPONENTS: ReadonlyMap<string, number> = new Map<string, number>([]);

/**
 * ISO 4217 currency codes in use, sorted: the ones to offer, without the withdrawn codes.
 *
 * Frozen, so a consumer cannot add or remove a currency.
 *
 * The exponents stay private: read them through {@link getCurrencyExponent}.
 */
export const CURRENCY_CODES: readonly string[] = Object.freeze([...CURRENCY_EXPONENTS.keys()].toSorted());

/**
 * Tells whether `code` is a known ISO 4217 currency code, in use or withdrawn (uppercase).
 *
 * @param code - The code to check, for example `"EUR"`.
 * @returns `true` if the code is known.
 */
export function isCurrencyCode(code: string): boolean {
  return CURRENCY_EXPONENTS.has(code) || isWithdrawnCurrencyCode(code);
}

/**
 * Tells whether ISO 4217 withdrew `code`: its amounts are still read, but no group may newly take it.
 *
 * @param code - The code to check.
 * @returns `true` if the code is withdrawn.
 */
export function isWithdrawnCurrencyCode(code: string): boolean {
  return WITHDRAWN_CURRENCY_EXPONENTS.has(code);
}

/**
 * Returns the exponent of a currency: the number of decimal digits of its minor unit.
 *
 * @param code - An ISO 4217 code, for example `"EUR"`.
 * @returns The exponent, for example `2` for EUR and `0` for JPY.
 * @throws {MoneyError} If the code is unknown.
 */
export function getCurrencyExponent(code: string): number {
  const exponent = CURRENCY_EXPONENTS.get(code) ?? WITHDRAWN_CURRENCY_EXPONENTS.get(code);

  if (exponent === undefined) {
    throw unknownCurrencyError(code);
  }

  return exponent;
}
