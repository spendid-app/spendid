import { describe, expect, test } from "bun:test";

import { MAX_AMOUNT_MINOR } from "@spendid/shared";
import {
  addMoney,
  AmountOverflowError,
  compareMoney,
  CurrencyMismatchError,
  equalsMoney,
  fromMinorUnits,
  type Money,
  MONEY_ERROR_CODES,
  negateMoney,
  subtractMoney,
  sumMoney,
  UnknownCurrencyError,
} from "../../src/index";

function eur(amount: number): Money {
  return fromMinorUnits(amount, "EUR");
}

const max = eur(MAX_AMOUNT_MINOR);

describe("addMoney", () => {
  test("adds two amounts", () => {
    expect(addMoney(eur(1050), eur(-50))).toEqual(eur(1000));
  });

  test("rejects a result beyond the cap", () => {
    expect(() => addMoney(max, eur(1))).toThrow(AmountOverflowError);
  });

  test("refuses to mix currencies", () => {
    expect(() => addMoney(eur(1), fromMinorUnits(1, "USD"))).toThrow(CurrencyMismatchError);
  });
});

describe("subtractMoney", () => {
  test("subtracts an amount", () => {
    expect(subtractMoney(eur(1000), eur(1050))).toEqual(eur(-50));
  });

  test("rejects a result beyond the cap", () => {
    expect(() => subtractMoney(negateMoney(max), eur(1))).toThrow(AmountOverflowError);
  });

  test("refuses to mix currencies", () => {
    expect(() => subtractMoney(eur(1), fromMinorUnits(1, "JPY"))).toThrow(CurrencyMismatchError);
  });
});

describe("negateMoney", () => {
  test("negates an amount", () => {
    expect(negateMoney(eur(5))).toEqual(eur(-5));
    expect(negateMoney(max)).toEqual(eur(-MAX_AMOUNT_MINOR));
  });

  test("keeps zero positive", () => {
    expect(Object.is(negateMoney(eur(0)).amount, 0)).toBe(true);
  });
});

describe("sumMoney", () => {
  test("sums an empty list to zero", () => {
    expect(sumMoney([], "JPY")).toEqual(fromMinorUnits(0, "JPY"));
  });

  test("sums a list", () => {
    expect(sumMoney([eur(1), eur(2), eur(-4)], "EUR")).toEqual(eur(-1));
  });

  test("only checks the final total against the cap", () => {
    expect(sumMoney([max, max, negateMoney(max)], "EUR")).toEqual(max);
  });

  test("rejects a total beyond the cap", () => {
    expect(() => sumMoney([max, eur(1)], "EUR")).toThrow(AmountOverflowError);
  });

  test("refuses an item in another currency", () => {
    expect(() => sumMoney([eur(1)], "USD")).toThrow(CurrencyMismatchError);
  });

  test("rejects an unknown currency", () => {
    expect(() => sumMoney([], "ABC")).toThrow(UnknownCurrencyError);
  });
});

describe("compareMoney", () => {
  test("orders amounts", () => {
    expect(compareMoney(eur(1), eur(2))).toBe(-1);
    expect(compareMoney(eur(2), eur(2))).toBe(0);
    expect(compareMoney(eur(3), eur(-3))).toBe(1);
  });

  test("works as a sort comparator", () => {
    expect([eur(3), eur(-1), eur(2)].toSorted(compareMoney)).toEqual([eur(-1), eur(2), eur(3)]);
  });

  test("refuses to mix currencies", () => {
    expect(() => compareMoney(eur(1), fromMinorUnits(1, "USD"))).toThrow(CurrencyMismatchError);
  });
});

describe("equalsMoney", () => {
  test("compares amount and currency", () => {
    expect(equalsMoney(eur(1), eur(1))).toBe(true);
    expect(equalsMoney(eur(1), eur(2))).toBe(false);
    expect(equalsMoney(eur(1), fromMinorUnits(1, "USD"))).toBe(false);
  });
});

test("gives the mismatch error a stable code and a full sentence", () => {
  const error = new CurrencyMismatchError("EUR", "USD");

  expect(error.code).toBe(MONEY_ERROR_CODES.currencyMismatch);
  expect(error.message).toBe('The currencies "EUR" and "USD" cannot be combined.');
});
