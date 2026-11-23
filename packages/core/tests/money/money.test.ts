import { describe, expect, test } from "bun:test";

import {
  AmountOverflowError,
  fromBigIntMinorUnits,
  fromMinorUnits,
  InvalidAmountError,
  MAX_AMOUNT_MINOR_UNITS,
  type Money,
  MONEY_ERROR_CODES,
  MoneyError,
  toBigIntMinorUnits,
  UnknownCurrencyError,
} from "../../src/index";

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
    expect(fromMinorUnits(MAX_AMOUNT_MINOR_UNITS, "EUR").amount).toBe(10 ** 12);
    expect(fromMinorUnits(-MAX_AMOUNT_MINOR_UNITS, "EUR").amount).toBe(-(10 ** 12));
  });

  test("rejects an amount beyond the cap", () => {
    expect(() => fromMinorUnits(MAX_AMOUNT_MINOR_UNITS + 1, "EUR")).toThrow(AmountOverflowError);
    expect(() => fromMinorUnits(-MAX_AMOUNT_MINOR_UNITS - 1, "EUR")).toThrow(AmountOverflowError);
  });

  test.each([1.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53])("rejects %p", (amount) => {
    expect(() => fromMinorUnits(amount, "EUR")).toThrow(InvalidAmountError);
  });

  test("rejects an unknown currency", () => {
    expect(() => fromMinorUnits(1, "ABC")).toThrow(UnknownCurrencyError);
  });

  test("stores negative zero as zero", () => {
    expect(Object.is(fromMinorUnits(-0, "EUR").amount, 0)).toBe(true);
  });

  test("gives the overflow error a stable code and a full sentence", () => {
    const error = new AmountOverflowError(10n ** 12n + 1n, MAX_AMOUNT_MINOR_UNITS);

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
    expect(() => fromBigIntMinorUnits(2n ** 64n, "EUR")).toThrow(AmountOverflowError);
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

    expect(() => toBigIntMinorUnits(forged)).toThrow(InvalidAmountError);
  });

  test("gives the invalid amount error a stable code", () => {
    expect(new InvalidAmountError("The amount is invalid.").code).toBe(MONEY_ERROR_CODES.invalidAmount);
  });
});
