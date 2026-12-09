/** Stable codes of the money errors, safe to compare, log or send to a client. */
export const MONEY_ERROR_CODES = {
  amountOverflow: "money.amount_overflow",
  unknownCurrency: "money.unknown_currency",
  currencyMismatch: "money.currency_mismatch",
  invalidAmount: "money.invalid_amount",
} as const;

/** Stable code of a {@link MoneyError}, one of the values of {@link MONEY_ERROR_CODES}. */
export type MoneyErrorCode = (typeof MONEY_ERROR_CODES)[keyof typeof MONEY_ERROR_CODES];

/** Error raised by the money module, carrying a stable {@link code}; its message is a full sentence. */
export class MoneyError extends Error {
  override readonly name = "MoneyError";

  /**
   * @param code - Stable code of the error, independent of the message wording.
   * @param message - Full sentence explaining the error.
   */
  constructor(
    readonly code: MoneyErrorCode,
    message: string,
  ) {
    super(message);
  }
}

/**
 * Builds the error raised when an amount, or the result of an operation, exceeds the cap in absolute value.
 *
 * @param amount - The amount that exceeds the cap, in minor units.
 * @param cap - The cap, in minor units.
 */
export function amountOverflowError(amount: bigint, cap: number): MoneyError {
  return new MoneyError(
    MONEY_ERROR_CODES.amountOverflow,
    `The amount ${amount} exceeds the cap of ${cap} minor units in absolute value.`,
  );
}

/** Builds the error raised when a currency code is not a known ISO 4217 code. */
export function unknownCurrencyError(currency: string): MoneyError {
  return new MoneyError(MONEY_ERROR_CODES.unknownCurrency, `The currency "${currency}" is not a known ISO 4217 code.`);
}

/**
 * Builds the error raised when an operation combines two amounts of different currencies.
 *
 * @param expected - The currency of the first operand.
 * @param actual - The currency of the other operand.
 */
export function currencyMismatchError(expected: string, actual: string): MoneyError {
  return new MoneyError(
    MONEY_ERROR_CODES.currencyMismatch,
    `The currencies "${expected}" and "${actual}" cannot be combined.`,
  );
}

/**
 * Builds the error raised when an amount is not a safe integer or a decimal string is not in the canonical form.
 *
 * @param message - A full sentence explaining why the amount is invalid.
 */
export function invalidAmountError(message: string): MoneyError {
  return new MoneyError(MONEY_ERROR_CODES.invalidAmount, message);
}
