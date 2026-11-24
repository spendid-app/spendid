/** Stable codes of the balance errors, safe to compare, log or send to a client. */
export const BALANCE_ERROR_CODES = {
  unknownExpenseType: "balance.unknown_expense_type",
  invalidReimbursement: "balance.invalid_reimbursement",
  duplicatePayer: "balance.duplicate_payer",
  invalidPayerAmount: "balance.invalid_payer_amount",
  payersSumMismatch: "balance.payers_sum_mismatch",
  sharesSumMismatch: "balance.shares_sum_mismatch",
  duplicateBalance: "balance.duplicate_balance",
  sumNotZero: "balance.sum_not_zero",
} as const;

/** Stable code of a {@link BalanceError}, one of the values of {@link BALANCE_ERROR_CODES}. */
export type BalanceErrorCode = (typeof BALANCE_ERROR_CODES)[keyof typeof BALANCE_ERROR_CODES];

/**
 * Base class of the errors raised by the balance module because of its inputs, carrying a stable {@link code}.
 *
 * Rules shared with other modules raise their errors instead: a currency mismatch is a `CurrencyMismatchError`, and a
 * total, an identifier or a share list is checked like a split (`InvalidTotalError`, `InvalidParticipantIdError`,
 * `DuplicateParticipantError`, `NegativeShareAmountError`).
 */
export abstract class BalanceError extends Error {
  /** Stable code of the error, independent of the message wording. */
  abstract readonly code: BalanceErrorCode;
}

/** Raised when the type of an expense is not one of the known expense types. */
export class UnknownExpenseTypeError extends BalanceError {
  override readonly name = "UnknownExpenseTypeError";
  readonly code = BALANCE_ERROR_CODES.unknownExpenseType;

  /**
   * @param index - Position of the expense in the list, from 0.
   * @param type - The rejected type.
   * @param known - The known types.
   */
  constructor(index: number, type: string, known: readonly string[]) {
    super(`The expense at index ${index} has the type "${type}", which is not one of ${known.join(", ")}.`);
  }
}

/** Raised when a reimbursement does not have exactly one payer and one payee, distinct from each other. */
export class InvalidReimbursementError extends BalanceError {
  override readonly name = "InvalidReimbursementError";
  readonly code = BALANCE_ERROR_CODES.invalidReimbursement;

  /** @param index - Position of the expense in the list, from 0. */
  constructor(index: number) {
    super(`The reimbursement at index ${index} does not have exactly one payer and one other participant as payee.`);
  }
}

/** Raised when a participant appears more than once among the payers of an expense. */
export class DuplicatePayerError extends BalanceError {
  override readonly name = "DuplicatePayerError";
  readonly code = BALANCE_ERROR_CODES.duplicatePayer;

  /**
   * @param index - Position of the expense in the list, from 0.
   * @param participantId - The repeated identifier.
   */
  constructor(index: number, participantId: string) {
    super(
      `The participant "${participantId}" appears more than once among the payers of the expense at index ${index}.`,
    );
  }
}

/** Raised when the amount of a payer is not strictly positive. */
export class InvalidPayerAmountError extends BalanceError {
  override readonly name = "InvalidPayerAmountError";
  readonly code = BALANCE_ERROR_CODES.invalidPayerAmount;

  /**
   * @param index - Position of the expense in the list, from 0.
   * @param participantId - The payer.
   * @param amount - The rejected amount, in minor units.
   */
  constructor(index: number, participantId: string, amount: bigint) {
    super(
      `The payer "${participantId}" of the expense at index ${index} pays ${amount} minor units ` +
        "instead of a positive amount.",
    );
  }
}

/** Raised when the payers of an expense do not sum to its total. */
export class PayersSumMismatchError extends BalanceError {
  override readonly name = "PayersSumMismatchError";
  readonly code = BALANCE_ERROR_CODES.payersSumMismatch;

  /**
   * @param index - Position of the expense in the list, from 0.
   * @param sum - The sum of the payers, in minor units.
   * @param total - The total of the expense, in minor units.
   */
  constructor(index: number, sum: bigint, total: bigint) {
    super(`The payers of the expense at index ${index} sum to ${sum} minor units instead of the total of ${total}.`);
  }
}

/** Raised when the shares of an expense do not sum to its total. */
export class SharesSumMismatchError extends BalanceError {
  override readonly name = "SharesSumMismatchError";
  readonly code = BALANCE_ERROR_CODES.sharesSumMismatch;

  /**
   * @param index - Position of the expense in the list, from 0.
   * @param sum - The sum of the shares, in minor units.
   * @param total - The total of the expense, in minor units.
   */
  constructor(index: number, sum: bigint, total: bigint) {
    super(`The shares of the expense at index ${index} sum to ${sum} minor units instead of the total of ${total}.`);
  }
}

/** Raised when a participant has more than one balance in the input of a settlement plan. */
export class DuplicateBalanceError extends BalanceError {
  override readonly name = "DuplicateBalanceError";
  readonly code = BALANCE_ERROR_CODES.duplicateBalance;

  /** @param participantId - The repeated identifier. */
  constructor(participantId: string) {
    super(`The participant "${participantId}" has more than one balance.`);
  }
}

/** Raised when the balances given to a settlement plan do not sum to zero. */
export class BalancesSumNotZeroError extends BalanceError {
  override readonly name = "BalancesSumNotZeroError";
  readonly code = BALANCE_ERROR_CODES.sumNotZero;

  /** @param sum - The sum of the balances, in minor units. */
  constructor(sum: bigint) {
    super(`The balances sum to ${sum} minor units instead of zero.`);
  }
}
