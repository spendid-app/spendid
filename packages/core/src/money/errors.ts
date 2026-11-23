/** Stable codes of the money errors, safe to compare, log or send to a client. */
export const MONEY_ERROR_CODES = {
  amountOverflow: "money.amount_overflow",
  unknownCurrency: "money.unknown_currency",
  currencyMismatch: "money.currency_mismatch",
  invalidAmount: "money.invalid_amount",
} as const;

/** Stable code of a {@link MoneyError}, one of the values of {@link MONEY_ERROR_CODES}. */
export type MoneyErrorCode = (typeof MONEY_ERROR_CODES)[keyof typeof MONEY_ERROR_CODES];

/** Base class of every error raised by the money module, carrying a stable {@link code}. */
export abstract class MoneyError extends Error {
  /** Stable code of the error, independent of the message wording. */
  abstract readonly code: MoneyErrorCode;
}

/** Raised when an amount, or the result of an operation, exceeds the cap in absolute value. */
export class AmountOverflowError extends MoneyError {
  override readonly name = "AmountOverflowError";
  readonly code = MONEY_ERROR_CODES.amountOverflow;

  /**
   * @param amount - The amount that exceeds the cap, in minor units.
   * @param cap - The cap, in minor units.
   */
  constructor(amount: bigint, cap: number) {
    super(`The amount ${amount} exceeds the cap of ${cap} minor units in absolute value.`);
  }
}

/** Raised when a currency code is not a known ISO 4217 code. */
export class UnknownCurrencyError extends MoneyError {
  override readonly name = "UnknownCurrencyError";
  readonly code = MONEY_ERROR_CODES.unknownCurrency;

  /** @param currency - The unknown code. */
  constructor(currency: string) {
    super(`The currency "${currency}" is not a known ISO 4217 code.`);
  }
}

/** Raised when an operation combines two amounts of different currencies. */
export class CurrencyMismatchError extends MoneyError {
  override readonly name = "CurrencyMismatchError";
  readonly code = MONEY_ERROR_CODES.currencyMismatch;

  /**
   * @param expected - The currency of the first operand.
   * @param actual - The currency of the other operand.
   */
  constructor(expected: string, actual: string) {
    super(`The currencies "${expected}" and "${actual}" cannot be combined.`);
  }
}

/**
 * Raised when an amount is not a safe integer or a decimal string is not in the canonical form.
 *
 * Its message is a full sentence explaining why the amount is invalid.
 */
export class InvalidAmountError extends MoneyError {
  override readonly name = "InvalidAmountError";
  readonly code = MONEY_ERROR_CODES.invalidAmount;
}
