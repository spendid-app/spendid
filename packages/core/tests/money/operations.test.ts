import { describe, expect, test } from "bun:test";

import { MAX_AMOUNT_MINOR } from "@spendid/shared";
import {
  addMoney,
  compareMoney,
  equalsMoney,
  fromMinorUnits,
  type Money,
  MONEY_ERROR_CODES,
  negateMoney,
  subtractMoney,
  sumMoney,
} from "../../src/index";
import { moneyErrorCodeOf, moneyErrorOf } from "./error-code";

function eur(amount: number): Money {
  return fromMinorUnits(amount, "EUR");
}

const max = eur(MAX_AMOUNT_MINOR);

describe("addMoney", () => {
  test("adds two amounts", () => {
    expect(addMoney(eur(1050), eur(-50))).toEqual(eur(1000));
  });

  test("rejects a result beyond the cap", () => {
    expect(moneyErrorCodeOf(() => addMoney(max, eur(1)))).toBe(MONEY_ERROR_CODES.amountOverflow);
  });

  test("refuses to mix currencies", () => {
    expect(moneyErrorCodeOf(() => addMoney(eur(1), fromMinorUnits(1, "USD")))).toBe(MONEY_ERROR_CODES.currencyMismatch);
  });
});

describe("subtractMoney", () => {
  test("subtracts an amount", () => {
    expect(subtractMoney(eur(1000), eur(1050))).toEqual(eur(-50));
  });

  test("rejects a result beyond the cap", () => {
    expect(moneyErrorCodeOf(() => subtractMoney(negateMoney(max), eur(1)))).toBe(MONEY_ERROR_CODES.amountOverflow);
  });

  test("refuses to mix currencies", () => {
    expect(moneyErrorCodeOf(() => subtractMoney(eur(1), fromMinorUnits(1, "JPY")))).toBe(
      MONEY_ERROR_CODES.currencyMismatch,
    );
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
    expect(moneyErrorCodeOf(() => sumMoney([max, eur(1)], "EUR"))).toBe(MONEY_ERROR_CODES.amountOverflow);
  });

  test("refuses an item in another currency", () => {
    expect(moneyErrorCodeOf(() => sumMoney([eur(1)], "USD"))).toBe(MONEY_ERROR_CODES.currencyMismatch);
  });

  test("rejects an unknown currency", () => {
    expect(moneyErrorCodeOf(() => sumMoney([], "ABC"))).toBe(MONEY_ERROR_CODES.unknownCurrency);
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
    expect(moneyErrorCodeOf(() => compareMoney(eur(1), fromMinorUnits(1, "USD")))).toBe(
      MONEY_ERROR_CODES.currencyMismatch,
    );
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
  const error = moneyErrorOf(() => addMoney(eur(1), fromMinorUnits(1, "USD")));

  expect(error.code).toBe(MONEY_ERROR_CODES.currencyMismatch);
  expect(error.message).toBe('The currencies "EUR" and "USD" cannot be combined.');
});
