import { getCurrencyExponent } from "@spendid/core";

/** An integer amount of minor units, scaled by a power of ten (`-1250E-2`). */
const SCALED_INTEGER = /^-?\d+E-\d+$/u;

/** Whether an amount shows its sign: always but on zero, or only when negative. */
type SignDisplay = "exceptZero" | "auto";

function isScaledInteger(text: string): text is Intl.StringNumericLiteral {
  return SCALED_INTEGER.test(text);
}

/**
 * Formats an amount of minor units in a currency for display.
 *
 * The amount stays a decimal string from end to end: `Intl.NumberFormat` reads `8640E-2` exactly, so an aggregate
 * larger than a safe integer loses no digit.
 *
 * @throws {RangeError} If `minor` is not an integer.
 */
function formatMinorUnits(minor: string, currency: string, locale: string, signDisplay: SignDisplay): string {
  const exponent = getCurrencyExponent(currency);
  const scaled = `${minor}E-${exponent}`;

  if (!isScaledInteger(scaled)) {
    throw new RangeError(`The amount "${minor}" is not an integer number of minor units.`);
  }

  // `Intl` takes its default digits from CLDR, which differs from ISO 4217 for some currencies.
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    signDisplay,
    minimumFractionDigits: exponent,
    maximumFractionDigits: exponent,
  }).format(scaled);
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

/** How a currency is named where it is chosen: its symbol and its code, or the code alone when they are the same. */
export function currencyLabel(currency: string, locale: string): string {
  const symbol = currencySymbol(currency, locale);

  return symbol === currency ? currency : `${symbol} ${currency}`;
}
