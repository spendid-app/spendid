import { memoize } from "./memoize";

/** The characters a locale writes numbers with: between the integer and the fraction, and between groups of digits. */
interface NumberSeparators {
  readonly decimal: string;
  readonly group: string;
}

/** A number that has both a group and a decimal separator in every locale, to read them from its formatted parts. */
const SEPARATOR_SAMPLE = 1000.5;

/** Digits between two group separators. */
const GROUP_SIZE = 3;

const WHITESPACE = /\s/gu;

const separatorsOf = memoize((locale: string): NumberSeparators => {
  const parts = new Intl.NumberFormat(locale, { useGrouping: "always" }).formatToParts(SEPARATOR_SAMPLE);

  return {
    decimal: parts.find((part) => part.type === "decimal")?.value ?? ".",
    group: parts.find((part) => part.type === "group")?.value ?? ",",
  };
});

function escapeRegExp(text: string): string {
  return text.replaceAll(/[\\^$.*+?()[\]{}|]/gu, String.raw`\$&`);
}

/** The digits of an integer part, without its group separators; `undefined` when they are misplaced. */
function integerDigits(text: string, group: string): string | undefined {
  if (/^\d+$/u.test(text)) {
    return text;
  }

  const grouped = new RegExp(String.raw`^\d{1,${GROUP_SIZE}}(?:${escapeRegExp(group)}\d{${GROUP_SIZE}})+$`, "u");

  return group !== "" && grouped.test(text) ? text.replaceAll(group, "") : undefined;
}

/** The characters that a text may separate its fraction with: that of the locale, and a point if it means nothing else. */
function decimalSeparators({ decimal, group }: NumberSeparators): string[] {
  return decimal === "." || group === "." ? [decimal] : [decimal, "."];
}

/**
 * Reads a decimal number typed in a locale as an integer of its smallest units, without floating point.
 *
 * Spaces are ignored. The fraction is separated by the decimal separator of the locale, or by a point where the locale
 * gives it no other meaning; group separators are accepted between groups of three digits only, so that a number is
 * never read in a way the user did not mean (`42.10` is refused in German rather than read as 4,210).
 *
 * @param text - The typed number, unsigned.
 * @param exponent - Number of decimal digits of the smallest unit: 2 for cents, 0 for a currency without them.
 * @param locale - Locale the number is typed in.
 * @returns The number of smallest units, or `undefined` when the text is not such a number.
 */
export function parseDecimalInput(text: string, exponent: number, locale: string): bigint | undefined {
  const separators = separatorsOf(locale);
  const compact = text.replaceAll(WHITESPACE, "");
  const separator = decimalSeparators(separators).find((candidate) => compact.includes(candidate));
  const [integer = "", fraction = "", ...rest] = separator === undefined ? [compact] : compact.split(separator);
  const digits = integerDigits(integer, separators.group);

  if (digits === undefined || rest.length > 0 || fraction.length > exponent || !/^\d*$/u.test(fraction)) {
    return undefined;
  }

  return BigInt(`${digits}${fraction.padEnd(exponent, "0")}`);
}

/**
 * Writes an integer of smallest units as a decimal number to edit in a locale, without group separators (`42,10`).
 *
 * @param units - The number of smallest units, unsigned.
 * @param exponent - Number of decimal digits of the smallest unit.
 * @param locale - Locale the number is edited in.
 * @returns The number, which {@link parseDecimalInput} reads back.
 */
export function formatDecimalInput(units: number | bigint, exponent: number, locale: string): string {
  const digits = BigInt(units)
    .toString()
    .padStart(exponent + 1, "0");

  if (exponent === 0) {
    return digits;
  }

  const cut = digits.length - exponent;

  return `${digits.slice(0, cut)}${separatorsOf(locale).decimal}${digits.slice(cut)}`;
}
