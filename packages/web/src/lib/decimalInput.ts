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

/**
 * The digits of an integer part, without its group separators; `undefined` when they are misplaced.
 *
 * No group starts with a zero: `0,500` is no way to write 500.
 */
function integerDigits(text: string, group: string): string | undefined {
  if (/^\d+$/u.test(text)) {
    return text;
  }

  const grouped = new RegExp(
    String.raw`^[1-9]\d{0,${GROUP_SIZE - 1}}(?:${escapeRegExp(group)}\d{${GROUP_SIZE}})+$`,
    "u",
  );

  return group !== "" && grouped.test(text) ? text.replaceAll(group, "") : undefined;
}

/**
 * The character that separates the fraction in a text, `undefined` when it has none.
 *
 * It is that of the locale, or the point or the comma that the keypad of a phone offers in its place, unless it can
 * separate groups there.
 */
function decimalSeparatorIn(text: string, { decimal, group }: NumberSeparators): string | undefined {
  if (text.includes(decimal)) {
    return decimal;
  }

  if (group === ",") {
    return text.includes(",") && integerDigits(text, group) === undefined ? "," : undefined;
  }

  return group !== "." && text.includes(".") ? "." : undefined;
}

/**
 * Whether a text has one comma that can as well separate a group of digits as a fraction: `1,500` with three decimals.
 *
 * With fewer decimals only the group is possible, and `0,500` can only be a fraction.
 */
function isAmbiguousComma(text: string, exponent: number, { decimal, group }: NumberSeparators): boolean {
  return (
    group === "," &&
    exponent >= GROUP_SIZE &&
    !text.includes(decimal) &&
    text.split(group).length === 2 &&
    integerDigits(text, group) !== undefined
  );
}

/**
 * Reads a decimal number typed in a locale as an integer of its smallest units, without floating point.
 *
 * Spaces are ignored. The fraction is separated by the decimal separator of the locale, by a point where the locale
 * gives it no other meaning, or by a comma where it cannot separate groups (`12,50` in English, but `1,234` is 1234,
 * and refused where it could be a fraction of three digits too).
 * Group separators are accepted between groups of three digits only, so that a number is never read in a way the user
 * did not mean (`42.10` is refused in German rather than read as 4,210).
 *
 * @param text - The typed number, unsigned.
 * @param exponent - Number of decimal digits of the smallest unit: 2 for cents, 0 for a currency without them.
 * @param locale - Locale the number is typed in.
 * @returns The number of smallest units, or `undefined` when the text is not such a number.
 */
export function parseDecimalInput(text: string, exponent: number, locale: string): bigint | undefined {
  const separators = separatorsOf(locale);
  const compact = text.replaceAll(WHITESPACE, "");

  if (isAmbiguousComma(compact, exponent, separators)) {
    return undefined;
  }

  const separator = decimalSeparatorIn(compact, separators);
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
