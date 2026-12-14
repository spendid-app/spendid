import { getCurrencyExponent } from "@spendid/core";

/** An integer amount of minor units, scaled by a power of ten (`-1250E-2`). */
const SCALED_INTEGER = /^-?\d+E-\d+$/u;

function isScaledInteger(text: string): text is Intl.StringNumericLiteral {
  return SCALED_INTEGER.test(text);
}

/**
 * Formats an amount of minor units in a currency for display, with its sign (`+€86.40`, `−€12.50`, `€0.00`).
 *
 * The amount stays a decimal string from end to end: `Intl.NumberFormat` reads `8640E-2` exactly, so an aggregate
 * larger than a safe integer loses no digit.
 *
 * @param minor - Integer amount of minor units, as a decimal string (`"-1250"`).
 * @param currency - ISO 4217 code of the amount.
 * @param locale - Locale of the display.
 * @throws {RangeError} If `minor` is not an integer.
 */
export function formatSignedMinor(minor: string, currency: string, locale: string): string {
  const exponent = getCurrencyExponent(currency);
  const scaled = `${minor}E-${exponent}`;

  if (!isScaledInteger(scaled)) {
    throw new RangeError(`The amount "${minor}" is not an integer number of minor units.`);
  }

  // `Intl` takes its default digits from CLDR, which differs from ISO 4217 for some currencies.
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    signDisplay: "exceptZero",
    minimumFractionDigits: exponent,
    maximumFractionDigits: exponent,
  }).format(scaled);
}
