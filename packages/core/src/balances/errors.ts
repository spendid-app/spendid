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
 * Error raised by the balance module because of its inputs, carrying a stable {@link code}.
 *
 * Its message is a full sentence.
 * Rules shared with other modules raise their errors instead: a currency mismatch is a `MoneyError` with the code
 * `money.currency_mismatch`, and a total, an identifier or a share list is checked like a split (`SplitError`).
 */
export class BalanceError extends Error {
  override readonly name = "BalanceError";

  /**
   * @param code - Stable code of the error, independent of the message wording.
   * @param message - Full sentence explaining the error.
   */
  constructor(
    readonly code: BalanceErrorCode,
    message: string,
  ) {
    super(message);
  }
}

/**
 * Builds the error raised when the type of an expense is not one of the known expense types.
 *
 * @param index - Position of the expense in the list, from 0.
 */
export function unknownExpenseTypeError(index: number, type: string, known: readonly string[]): BalanceError {
  return new BalanceError(
    BALANCE_ERROR_CODES.unknownExpenseType,
    `The expense at index ${index} has the type "${type}", which is not one of ${known.join(", ")}.`,
  );
}

/**
 * Builds the error raised when a reimbursement does not have exactly one payer and one payee, distinct from each other.
 *
 * @param index - Position of the expense in the list, from 0.
 */
export function invalidReimbursementError(index: number): BalanceError {
  return new BalanceError(
    BALANCE_ERROR_CODES.invalidReimbursement,
    `The reimbursement at index ${index} does not have exactly one payer and one other participant as payee.`,
  );
}

/**
 * Builds the error raised when a participant appears more than once among the payers of an expense.
 *
 * @param index - Position of the expense in the list, from 0.
 */
export function duplicatePayerError(index: number, participantId: string): BalanceError {
  return new BalanceError(
    BALANCE_ERROR_CODES.duplicatePayer,
    `The participant "${participantId}" appears more than once among the payers of the expense at index ${index}.`,
  );
}

/**
 * Builds the error raised when the amount of a payer is not strictly positive.
 *
 * @param index - Position of the expense in the list, from 0.
 * @param amount - The rejected amount, in minor units.
 */
export function invalidPayerAmountError(index: number, participantId: string, amount: bigint): BalanceError {
  return new BalanceError(
    BALANCE_ERROR_CODES.invalidPayerAmount,
    `The payer "${participantId}" of the expense at index ${index} pays ${amount} minor units ` +
      "instead of a positive amount.",
  );
}

/**
 * Builds the error raised when the payers of an expense do not sum to its total.
 *
 * @param index - Position of the expense in the list, from 0.
 * @param sum - The sum of the payers, in minor units.
 * @param total - The total of the expense, in minor units.
 */
export function payersSumMismatchError(index: number, sum: bigint, total: bigint): BalanceError {
  return new BalanceError(
    BALANCE_ERROR_CODES.payersSumMismatch,
    `The payers of the expense at index ${index} sum to ${sum} minor units instead of the total of ${total}.`,
  );
}

/**
 * Builds the error raised when the shares of an expense do not sum to its total.
 *
 * @param index - Position of the expense in the list, from 0.
 * @param sum - The sum of the shares, in minor units.
 * @param total - The total of the expense, in minor units.
 */
export function sharesSumMismatchError(index: number, sum: bigint, total: bigint): BalanceError {
  return new BalanceError(
    BALANCE_ERROR_CODES.sharesSumMismatch,
    `The shares of the expense at index ${index} sum to ${sum} minor units instead of the total of ${total}.`,
  );
}

/** Builds the error raised when a participant has more than one balance in the input of a settlement plan. */
export function duplicateBalanceError(participantId: string): BalanceError {
  return new BalanceError(
    BALANCE_ERROR_CODES.duplicateBalance,
    `The participant "${participantId}" has more than one balance.`,
  );
}

/**
 * Builds the error raised when the balances given to a settlement plan do not sum to zero.
 *
 * @param sum - The sum of the balances, in minor units.
 */
export function balancesSumNotZeroError(sum: bigint): BalanceError {
  return new BalanceError(BALANCE_ERROR_CODES.sumNotZero, `The balances sum to ${sum} minor units instead of zero.`);
}
