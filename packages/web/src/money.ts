import { getCurrencyExponent } from "@spendid/core";
import { memoize } from "./memoize";

/** An integer amount of minor units, scaled by a power of ten (`-1250E-2`). */
const SCALED_INTEGER = /^-?\d+E-\d+$/u;

/** Whether an amount shows its sign: always but on zero, or only when negative. */
type SignDisplay = "exceptZero" | "auto";

function isScaledInteger(text: string): text is Intl.StringNumericLiteral {
  return SCALED_INTEGER.test(text);
}

/** Gives the formatter of the amounts of a currency. */
const amountFormatter = memoize((currency: string, locale: string, signDisplay: SignDisplay) => {
  // `Intl` takes its default digits from CLDR, which differs from ISO 4217 for some currencies.
  const exponent = getCurrencyExponent(currency);

  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    signDisplay,
    minimumFractionDigits: exponent,
    maximumFractionDigits: exponent,
  });
});

/**
 * Formats an amount of minor units in a currency for display.
 *
 * The amount stays a decimal string from end to end: `Intl.NumberFormat` reads `8640E-2` exactly, so an aggregate
 * larger than a safe integer loses no digit.
 *
 * @throws {RangeError} If `minor` is not an integer.
 */
function formatMinorUnits(minor: string, currency: string, locale: string, signDisplay: SignDisplay): string {
  const scaled = `${minor}E-${getCurrencyExponent(currency)}`;

  if (!isScaledInteger(scaled)) {
    throw new RangeError(`The amount "${minor}" is not an integer number of minor units.`);
  }

  return amountFormatter(currency, locale, signDisplay).format(scaled);
}

/**
 * Formats an amount of minor units in a currency for display, with its sign (`+€86.40`, `−€12.50`, `€0.00`).
 *
 * @param minor - Integer amount of minor units, as a decimal string (`"-1250"`).
 * @param currency - ISO 4217 code of the amount.
 * @param locale - Locale of the display.
 * @throws {RangeError} If `minor` is not an integer.
 */
export function formatSignedMinor(minor: string, currency: string, locale: string): string {
  return formatMinorUnits(minor, currency, locale, "exceptZero");
}

/**
 * Formats an amount of minor units in a currency for display, a sign on a negative amount only (`€1,842.60`).
 *
 * @param minor - Integer amount of minor units, as a decimal string (`"184260"`).
 * @param currency - ISO 4217 code of the amount.
 * @param locale - Locale of the display.
 * @throws {RangeError} If `minor` is not an integer.
 */
export function formatMinor(minor: string, currency: string, locale: string): string {
  return formatMinorUnits(minor, currency, locale, "auto");
}

/**
 * Gives the symbol a currency is written with in a locale (`€`, `$`, `¥`).
 *
 * @param currency - ISO 4217 code of the currency.
 * @param locale - Locale of the display.
 * @returns The narrow symbol, or the code itself for a currency that has none (`CHF`).
 */
export function currencySymbol(currency: string, locale: string): string {
  const parts = new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    currencyDisplay: "narrowSymbol",
  }).formatToParts(0);

  return parts.find((part) => part.type === "currency")?.value ?? currency;
}

/** Which way the money of a balance goes: what I am owed, what I owe, or `undefined` when it is nil. */
export type BalanceSide = "owed" | "owe" | undefined;

/** The side of a balance of minor units. */
export function balanceSideOf(minor: bigint): BalanceSide {
  if (minor === 0n) {
    return undefined;
  }

  return minor > 0n ? "owed" : "owe";
}

/** How a currency is named where it is chosen: its symbol and its code, or the code alone when they are the same. */
export function currencyLabel(currency: string, locale: string): string {
  const symbol = currencySymbol(currency, locale);

  return symbol === currency ? currency : `${symbol} ${currency}`;
}

/** Gives the formatter of the percentages of a locale. */
const percentFormatter = memoize(
  (locale: string) => new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 2 }),
);

/**
 * Formats a ratio as a percentage (`0.125` gives `12.5%`).
 *
 * @param ratio - The ratio, 1 for a hundred percent.
 * @param locale - Locale of the display.
 */
export function formatPercent(ratio: number, locale: string): string {
  return percentFormatter(locale).format(ratio);
}

/** Exponent of a basis point in a ratio: 10,000 of them make a hundred percent. */
const BASIS_POINT_EXPONENT = 4;

/**
 * Formats basis points as a percentage, exactly (`1250` gives `12.5%`).
 *
 * @param basisPoints - The percentage, in hundredths of a percent.
 * @param locale - Locale of the display.
 */
export function formatBasisPoints(basisPoints: bigint, locale: string): string {
  const scaled = `${basisPoints}E-${BASIS_POINT_EXPONENT}`;

  if (!isScaledInteger(scaled)) {
    throw new RangeError(`The basis points "${basisPoints}" are not an integer.`);
  }

  return percentFormatter(locale).format(scaled);
}
