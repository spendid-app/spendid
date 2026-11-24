import { getCurrencyExponent } from "./currencies";
import { InvalidAmountError } from "./errors";
import { fromBigIntMinorUnits, type Money, toBigIntMinorUnits } from "./money";

/**
 * Formats an amount as a neutral decimal string, without currency symbol or thousands separator.
 *
 * The string is an optional `-`, the integer part without leading zeros, then a `.` and exactly as many digits as the
 * currency exponent (no `.` when the exponent is 0). Localized display belongs to the clients, through
 * `Intl.NumberFormat`.
 *
 * @example formatMoney(fromMinorUnits(-1050, "EUR")) === "-10.50"
 * @example formatMoney(fromMinorUnits(1500, "JPY")) === "1500"
 * @param money - The amount to format.
 * @returns The canonical decimal string, accepted back by {@link parseMoney}.
 */
export function formatMoney(money: Money): string {
  const exponent = getCurrencyExponent(money.currency);
  const amount = toBigIntMinorUnits(money);
  const sign = amount < 0n ? "-" : "";
  // Stryker disable next-line EqualityOperator: the opposite of zero is zero.
  const digits = (amount < 0n ? -amount : amount).toString().padStart(exponent + 1, "0");

  if (exponent === 0) {
    return `${sign}${digits}`;
  }

  const cut = digits.length - exponent;

  return `${sign}${digits.slice(0, cut)}.${digits.slice(cut)}`;
}

/**
 * Parses a decimal string in the canonical form produced by {@link formatMoney}, without floating-point numbers.
 *
 * Parsing is strict: no `+`, no spaces, no leading zeros, no `-0`, no exponent notation, and exactly as many decimal
 * digits as the currency exponent (`"10.50"` for EUR, not `"10.5"`). Clients normalize user input before calling it.
 *
 * @example parseMoney("10.50", "EUR") is 1050 minor units of EUR
 * @param text - The decimal string.
 * @param currency - ISO 4217 code that gives the expected number of decimal digits.
 * @returns The parsed value.
 * @throws {UnknownCurrencyError} If the currency is not known.
 * @throws {InvalidAmountError} If `text` is not in the canonical form.
 * @throws {AmountOverflowError} If the amount exceeds the cap.
 */
export function parseMoney(text: string, currency: string): Money {
  const exponent = getCurrencyExponent(currency);
  const fraction = exponent === 0 ? "" : String.raw`\.\d{${exponent}}`;
  const pattern = new RegExp(String.raw`^(-?)(0|[1-9]\d*)(${fraction})$`, "u");
  const match = pattern.exec(text);

  if (match === null) {
    throw new InvalidAmountError(
      `The text "${text}" is not a canonical decimal amount with ${exponent} decimal digits.`,
    );
  }

  const [, sign = "", integer = "", decimals = ""] = match;
  const amount = BigInt(`${integer}${decimals.slice(1)}`);

  if (sign === "-" && amount === 0n) {
    throw new InvalidAmountError(`The text "${text}" is a negative zero, write it without a sign.`);
  }

  return fromBigIntMinorUnits(sign === "-" ? -amount : amount, currency);
}
