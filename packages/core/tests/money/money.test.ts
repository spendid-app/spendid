import { describe, expect, test } from "bun:test";

import { MAX_AMOUNT_MINOR } from "@spendid/shared";
import {
  fromBigIntMinorUnits,
  fromMinorUnits,
  type Money,
  MONEY_ERROR_CODES,
  MoneyError,
  toBigIntMinorUnits,
} from "../../src/index";
import { moneyErrorCodeOf, moneyErrorOf } from "./error-code";

describe("fromMinorUnits", () => {
  test("builds a frozen value", () => {
    const money = fromMinorUnits(1050, "EUR");

    expect(money).toEqual({
      amount: 1050,
      currency: "EUR",
    });
    expect(Object.isFrozen(money)).toBe(true);
  });

  test("accepts the cap in both directions", () => {
    expect(fromMinorUnits(MAX_AMOUNT_MINOR, "EUR").amount).toBe(10 ** 12);
    expect(fromMinorUnits(-MAX_AMOUNT_MINOR, "EUR").amount).toBe(-(10 ** 12));
  });

  test("rejects an amount beyond the cap", () => {
    expect(moneyErrorCodeOf(() => fromMinorUnits(MAX_AMOUNT_MINOR + 1, "EUR"))).toBe(MONEY_ERROR_CODES.amountOverflow);
    expect(moneyErrorCodeOf(() => fromMinorUnits(-MAX_AMOUNT_MINOR - 1, "EUR"))).toBe(MONEY_ERROR_CODES.amountOverflow);
  });

  test.each([1.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53])("rejects %p", (amount) => {
    expect(moneyErrorCodeOf(() => fromMinorUnits(amount, "EUR"))).toBe(MONEY_ERROR_CODES.invalidAmount);
  });

  test("rejects an unknown currency", () => {
    expect(moneyErrorCodeOf(() => fromMinorUnits(1, "ABC"))).toBe(MONEY_ERROR_CODES.unknownCurrency);
  });

  test("stores negative zero as zero", () => {
    expect(Object.is(fromMinorUnits(-0, "EUR").amount, 0)).toBe(true);
  });

  test("gives the overflow error a stable code and a full sentence", () => {
    const error = moneyErrorOf(() => fromBigIntMinorUnits(10n ** 12n + 1n, "EUR"));

    expect(error).toBeInstanceOf(MoneyError);
    expect(error.code).toBe(MONEY_ERROR_CODES.amountOverflow);
    expect(error.message).toBe(
      "The amount 1000000000001 exceeds the cap of 1000000000000 minor units in absolute value.",
    );
  });
});

describe("fromBigIntMinorUnits", () => {
  test("converts an amount within the cap", () => {
    expect(fromBigIntMinorUnits(-42n, "JPY")).toEqual({
      amount: -42,
      currency: "JPY",
    });
  });

  test("rejects a large bigint without losing precision", () => {
    expect(moneyErrorCodeOf(() => fromBigIntMinorUnits(2n ** 64n, "EUR"))).toBe(MONEY_ERROR_CODES.amountOverflow);
  });
});

describe("toBigIntMinorUnits", () => {
  test("returns the amount as a bigint", () => {
    expect(toBigIntMinorUnits(fromMinorUnits(-7, "EUR"))).toBe(-7n);
  });

  test("rejects a value not built by the module", () => {
    const forged: Money = {
      amount: 0.5,
      currency: "EUR",
    };

    expect(moneyErrorCodeOf(() => toBigIntMinorUnits(forged))).toBe(MONEY_ERROR_CODES.invalidAmount);
  });
});
