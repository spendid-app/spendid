/**
 * Entry point of `@spendid/core`: pure business algorithms shared by the server and the web
 * client. For now, the money module (currencies, the `Money` type, operations, neutral formatting
 * and typed errors) and the split module (shares of an expense by largest remainder).
 *
 * @module
 */

export { CURRENCY_EXPONENTS, getCurrencyExponent, isCurrencyCode } from "./money/currencies";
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
export { MAX_AMOUNT_MINOR_UNITS } from "./money/limits";
export {
  fromBigIntMinorUnits,
  fromMinorUnits,
  type Money,
  toBigIntMinorUnits,
} from "./money/money";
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
export {
  type ParticipantShare,
  type ShareInput,
  SPLIT_METHODS,
  type SplitMethod,
} from "./splits/types";
