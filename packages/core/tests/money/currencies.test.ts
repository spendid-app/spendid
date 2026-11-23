import { describe, expect, test } from "bun:test";

import {
  CURRENCY_EXPONENTS,
  getCurrencyExponent,
  isCurrencyCode,
  MONEY_ERROR_CODES,
  UnknownCurrencyError,
} from "../../src/index";

describe("currencies", () => {
  test("lists the 165 ISO 4217 codes that have a minor unit", () => {
    expect(CURRENCY_EXPONENTS.size).toBe(165);
  });

  test("uses uppercase three-letter codes and exponents among 0, 2, 3 and 4", () => {
    for (const [code, exponent] of CURRENCY_EXPONENTS) {
      expect(code).toMatch(/^[A-Z]{3}$/u);
      expect([0, 2, 3, 4]).toContain(exponent);
    }
  });

  test.each([
    ["EUR", 2],
    ["USD", 2],
    ["JPY", 0],
    ["KRW", 0],
    ["XOF", 0],
    ["KWD", 3],
    ["TND", 3],
    ["CLF", 4],
    ["UYW", 4],
  ])("gives the exponent of %s", (code, exponent) => {
    expect(getCurrencyExponent(code)).toBe(exponent);
  });

  test.each(["XAU", "XXX", "XTS", "HRK", "eur", "EURO", "", "constructor", "__proto__"])(
    "rejects %p",
    (code) => {
      expect(isCurrencyCode(code)).toBe(false);
      expect(() => getCurrencyExponent(code)).toThrow(UnknownCurrencyError);
    },
  );

  test("gives the unknown currency error a stable code and a full sentence", () => {
    const error = new UnknownCurrencyError("ABC");

    expect(error.code).toBe(MONEY_ERROR_CODES.unknownCurrency);
    expect(error.name).toBe("UnknownCurrencyError");
    expect(error.message).toBe('The currency "ABC" is not a known ISO 4217 code.');
  });
});
