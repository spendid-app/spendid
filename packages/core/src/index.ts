/**
 * Entry point of `@spendid/core`: pure business algorithms shared by the server and the web
 * client. For now, the money module: currencies, the `Money` type, operations, neutral formatting
 * and typed errors.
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
