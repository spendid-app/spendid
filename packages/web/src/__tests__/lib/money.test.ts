import { CURRENCY_CODES, getCurrencyExponent } from "@spendid/core";
import { describe, expect, test } from "vitest";
import { WITHDRAWN_CODE, withdrawMadeUpCode } from "../../../../core/tests/money/withdrawn-code";
import { currencySymbol, formatMinor, formatSignedMinor } from "../../lib/money";

describe("formatMinor", () => {
  test("formats minor units with a sign on a negative amount only", () => {
    expect(formatMinor("184260", "EUR", "en-US")).toBe("€1,842.60");
    expect(formatMinor("1500", "JPY", "en-US")).toBe("¥1,500");
    expect(formatMinor("-1250", "EUR", "en-US")).toBe("-€12.50");
  });

  test("rejects an amount that is not an integer of minor units", () => {
    expect(() => formatMinor("12.5", "EUR", "en-US")).toThrow(RangeError);
  });
});

describe("formatSignedMinor", () => {
  test("formats minor units with the digits and the sign of the currency", () => {
    expect(formatSignedMinor("8640", "EUR", "en-US")).toBe("+€86.40");
    expect(formatSignedMinor("-1250", "EUR", "en-US")).toBe("-€12.50");
    expect(formatSignedMinor("0", "EUR", "en-US")).toBe("€0.00");
    expect(formatSignedMinor("1500", "JPY", "en-US")).toBe("+¥1,500");
  });

  test("shows the decimals of the currency table for every currency", () => {
    const mismatches = CURRENCY_CODES.filter((currency) => {
      const fraction = /\d\.(\d+)/u.exec(formatSignedMinor("1", currency, "en-US"))?.[1] ?? "";

      return fraction.length !== getCurrencyExponent(currency);
    });

    expect(mismatches).toEqual([]);
  });

  test("still shows an amount in a withdrawn currency, with its decimals", () => {
    const restore = withdrawMadeUpCode();

    try {
      expect(formatSignedMinor("1234", WITHDRAWN_CODE, "en-US")).toContain("1.234");
    } finally {
      restore();
    }
  });

  test("follows the conventions of the locale", () => {
    expect(formatSignedMinor("8640", "EUR", "fr-FR")).toBe("+86,40 €");
  });

  test("keeps every digit of an aggregate beyond the safe integers", () => {
    expect(formatSignedMinor("123456789012345678", "EUR", "en-US")).toBe("+€1,234,567,890,123,456.78");
  });

  test("refuses an amount that is not an integer", () => {
    expect(() => formatSignedMinor("12.5", "EUR", "en-US")).toThrow(RangeError);
  });
});

describe("currencySymbol", () => {
  test("gives the narrow symbol of a currency, or its code when it has none", () => {
    expect(currencySymbol("EUR", "en-US")).toBe("€");
    expect(currencySymbol("USD", "en-US")).toBe("$");
    expect(currencySymbol("JPY", "en-US")).toBe("¥");
    expect(currencySymbol("CHF", "en-US")).toBe("CHF");
  });
});
