import { describe, expect, test } from "bun:test";

import { MAX_AMOUNT_MINOR } from "@spendid/shared";
import { formatMoney, fromMinorUnits, parseMoney, MONEY_ERROR_CODES } from "../../src/index";
import { moneyErrorCodeOf } from "./error-code";

describe("formatMoney", () => {
  test.each([
    [1050, "EUR", "10.50"],
    [-1050, "EUR", "-10.50"],
    [5, "EUR", "0.05"],
    [-5, "EUR", "-0.05"],
    [0, "EUR", "0.00"],
    [1500, "JPY", "1500"],
    [-1, "JPY", "-1"],
    [0, "JPY", "0"],
    [1234, "KWD", "1.234"],
    [1, "CLF", "0.0001"],
    [MAX_AMOUNT_MINOR, "EUR", "10000000000.00"],
    [-MAX_AMOUNT_MINOR, "JPY", "-1000000000000"],
  ])("formats %p %s as %p", (amount, currency, text) => {
    expect(formatMoney(fromMinorUnits(amount, currency))).toBe(text);
  });
});

describe("parseMoney", () => {
  test.each([
    ["10.50", "EUR", 1050],
    ["-0.05", "EUR", -5],
    ["0.00", "EUR", 0],
    ["1500", "JPY", 1500],
    ["1.234", "KWD", 1234],
    ["-0.0001", "CLF", -1],
    ["10000000000.00", "EUR", MAX_AMOUNT_MINOR],
  ])("parses %p in %s", (text, currency, amount) => {
    expect(parseMoney(text, currency)).toEqual(fromMinorUnits(amount, currency));
  });

  test.each([
    ["10.5", "EUR"],
    ["10.500", "EUR"],
    ["10", "EUR"],
    ["10.", "EUR"],
    [".50", "EUR"],
    ["010.50", "EUR"],
    ["+10.50", "EUR"],
    [" 10.50", "EUR"],
    ["10.50 ", "EUR"],
    ["10,50", "EUR"],
    ["1 000.00", "EUR"],
    ["1e3", "JPY"],
    ["1.0", "JPY"],
    ["-0", "JPY"],
    ["-0.00", "EUR"],
    ["", "EUR"],
    ["-", "EUR"],
    ["١٠.٥٠", "EUR"],
    ["Infinity", "JPY"],
  ])("rejects %p in %s", (text, currency) => {
    expect(moneyErrorCodeOf(() => parseMoney(text, currency))).toBe(MONEY_ERROR_CODES.invalidAmount);
  });

  test("rejects an amount beyond the cap without losing precision", () => {
    expect(moneyErrorCodeOf(() => parseMoney("10000000000.01", "EUR"))).toBe(MONEY_ERROR_CODES.amountOverflow);
    expect(moneyErrorCodeOf(() => parseMoney("99999999999999999999999.00", "EUR"))).toBe(
      MONEY_ERROR_CODES.amountOverflow,
    );
  });

  test("rejects an unknown currency", () => {
    expect(moneyErrorCodeOf(() => parseMoney("1.00", "ABC"))).toBe(MONEY_ERROR_CODES.unknownCurrency);
  });

  test("explains a rejection with a full sentence", () => {
    expect(() => parseMoney("10.5", "EUR")).toThrow(
      'The text "10.5" is not a canonical decimal amount with 2 decimal digits.',
    );
  });
});
