/**
 * Entry point of `@spendid/core`: pure business algorithms shared by the server and the web client.
 *
 * The money module (currencies, the `Money` type, operations, neutral formatting and typed errors), the split module
 * (shares of an expense by largest remainder) and the balance module (balances of a group and its settlement plan).
 *
 * @module
 */

export { computeBalances } from "./balances/balances";
export {
  BALANCE_ERROR_CODES,
  BalanceError,
  type BalanceErrorCode,
  BalancesSumNotZeroError,
  DuplicateBalanceError,
  DuplicatePayerError,
  InvalidPayerAmountError,
  InvalidReimbursementError,
  PayersSumMismatchError,
  SharesSumMismatchError,
  UnknownExpenseTypeError,
} from "./balances/errors";
export { computeSettlementPlan } from "./balances/settlement";
export type { ExpenseEntry, ParticipantBalance, Payer, Transfer } from "./balances/types";
export { CURRENCY_CODES, getCurrencyExponent, isCurrencyCode } from "./money/currencies";
export {
  AmountOverflowError,
  CurrencyMismatchError,
  InvalidAmountError,
  MONEY_ERROR_CODES,
  MoneyError,
  type MoneyErrorCode,
  UnknownCurrencyError,
} from "./money/errors";
export { formatMoney, parseMoney } from "./money/format";
export { fromBigIntMinorUnits, fromMinorUnits, type Money, toBigIntMinorUnits } from "./money/money";
export {
  addMoney,
  type Comparison,
  compareMoney,
  equalsMoney,
  negateMoney,
  subtractMoney,
  sumMoney,
} from "./money/operations";
export {
  AmountsSumMismatchError,
  BasisPointsOutOfRangeError,
  DuplicateParticipantError,
  InvalidParticipantIdError,
  InvalidTotalError,
  MissingShareValueError,
  NegativeShareAmountError,
  NoParticipantsError,
  PercentagesSumMismatchError,
  SPLIT_ERROR_CODES,
  SplitError,
  type SplitErrorCode,
  UnknownSplitMethodError,
  WeightOutOfRangeError,
} from "./splits/errors";
export { computeShares } from "./splits/split";
export type { ParticipantShare, ShareInput } from "./splits/types";
