import { describe, expect, test } from "bun:test";

import { CURRENCY_CODES, getCurrencyExponent, isCurrencyCode, MONEY_ERROR_CODES } from "../../src/index";
import { moneyErrorCodeOf, moneyErrorOf } from "./error-code";
import currenciesFile from "../../../fixtures/currencies.json" with { type: "json" };

describe("the currency table follows packages/fixtures/currencies.json", () => {
  test("lists the same codes", () => {
    expect([...CURRENCY_CODES]).toEqual(Object.keys(currenciesFile.currencies).toSorted());
  });

  test("gives the same exponent to every code", () => {
    for (const [code, exponent] of Object.entries(currenciesFile.currencies)) {
      expect(getCurrencyExponent(code)).toBe(exponent);
    }
  });
});

describe("currencies", () => {
  test("lists the 165 ISO 4217 codes that have a minor unit", () => {
    expect(CURRENCY_CODES).toHaveLength(165);
  });

  test("uses sorted uppercase three-letter codes and exponents among 0, 2, 3 and 4", () => {
    expect(CURRENCY_CODES).toEqual(CURRENCY_CODES.toSorted());

    for (const code of CURRENCY_CODES) {
      expect(code).toMatch(/^[A-Z]{3}$/u);
      expect(isCurrencyCode(code)).toBe(true);
      expect([0, 2, 3, 4]).toContain(getCurrencyExponent(code));
    }
  });

  test("cannot be changed by a consumer", () => {
    expect(Object.isFrozen(CURRENCY_CODES)).toBe(true);
    expect(() => Reflect.apply(Array.prototype.push, CURRENCY_CODES, ["ABC"])).toThrow(TypeError);
    expect(() => Object.assign(CURRENCY_CODES, { 0: "ABC" })).toThrow(TypeError);
    expect(() => Reflect.apply(Array.prototype.pop, CURRENCY_CODES, [])).toThrow(TypeError);
    expect(CURRENCY_CODES).toHaveLength(165);
    expect(isCurrencyCode("ABC")).toBe(false);
    expect(getCurrencyExponent("AED")).toBe(2);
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

  test.each(["XAU", "XXX", "XTS", "HRK", "eur", "EURO", "", "constructor", "__proto__"])("rejects %p", (code) => {
    expect(isCurrencyCode(code)).toBe(false);
    expect(moneyErrorCodeOf(() => getCurrencyExponent(code))).toBe(MONEY_ERROR_CODES.unknownCurrency);
  });

  test("gives the unknown currency error a stable code and a full sentence", () => {
    const error = moneyErrorOf(() => getCurrencyExponent("ABC"));

    expect(error.code).toBe(MONEY_ERROR_CODES.unknownCurrency);
    expect(error.message).toBe('The currency "ABC" is not a known ISO 4217 code.');
  });
});
