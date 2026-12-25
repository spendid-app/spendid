import { describe, expect, test } from "vitest";
import { formatDecimalInput, parseDecimalInput } from "../../lib/decimalInput";

describe("parseDecimalInput", () => {
  test.each([
    ["42.10", 2, "en-US", 4210n],
    ["42.1", 2, "en-US", 4210n],
    ["42", 2, "en-US", 4200n],
    ["1,234.56", 2, "en-US", 123_456n],
    [" 1 234,56 ", 2, "fr-FR", 123_456n],
    ["42,10", 2, "fr-FR", 4210n],
    ["42.10", 2, "fr-FR", 4210n],
    ["1.234,56", 2, "de-DE", 123_456n],
    ["1500", 0, "ja-JP", 1500n],
    ["12.345", 3, "en-US", 12_345n],
    ["12,3", 3, "fr-FR", 12_300n],
    ["0.07", 2, "en-US", 7n],
    ["12,50", 2, "en-US", 1250n],
    ["12,5", 2, "en-US", 1250n],
    ["1234,56", 2, "en-US", 123_456n],
    ["1,234", 2, "en-US", 123_400n],
    ["1,50", 3, "en-US", 1500n],
    ["1,234.000", 3, "en-US", 1_234_000n],
    ["1,234,567", 3, "en-US", 1_234_567_000n],
    ["0,500", 3, "en-US", 500n],
  ])("reads %s with %i decimals in %s", (text, exponent, locale, expected) => {
    expect(parseDecimalInput(text, exponent, locale)).toBe(expected);
  });

  test.each([
    ["", 2, "en-US"],
    ["abc", 2, "en-US"],
    ["-5", 2, "en-US"],
    ["1e3", 2, "en-US"],
    ["42.105", 2, "en-US"],
    ["42.5", 0, "ja-JP"],
    ["12.3456", 3, "en-US"],
    ["1.2.3", 2, "en-US"],
    ["42,5", 0, "en-US"],
    ["0,500", 2, "en-US"],
    ["1,2345", 2, "en-US"],
    ["1,23,45", 2, "en-US"],
    ["1,23.45", 2, "en-US"],
    ["1.234,56", 2, "en-US"],
    ["1,500", 3, "en-US"],
    ["42.10", 2, "de-DE"],
    ["1.234,56", 2, "fr-FR"],
  ])("refuses %s with %i decimals in %s rather than guess", (text, exponent, locale) => {
    expect(parseDecimalInput(text, exponent, locale)).toBeUndefined();
  });

  test("reads an amount beyond the safe integers exactly", () => {
    expect(parseDecimalInput("123456789012345678.91", 2, "en-US")).toBe(12_345_678_901_234_567_891n);
  });
});

describe("formatDecimalInput", () => {
  test.each([
    [4210, 2, "en-US", "42.10"],
    [4210, 2, "fr-FR", "42,10"],
    [7, 2, "en-US", "0.07"],
    [1500, 0, "ja-JP", "1500"],
    [12_345, 3, "de-DE", "12,345"],
    [123_456_789n, 2, "en-US", "1234567.89"],
  ])("writes %s with %i decimals in %s", (units, exponent, locale, expected) => {
    expect(formatDecimalInput(units, exponent, locale)).toBe(expected);
  });

  test.each(["en-US", "fr-FR", "de-DE", "ja-JP"])("writes what it reads back in %s", (locale) => {
    for (const exponent of [0, 2, 3]) {
      for (const units of [0n, 5n, 1234n, 1_000_000_000_000n]) {
        expect(parseDecimalInput(formatDecimalInput(units, exponent, locale), exponent, locale)).toBe(units);
      }
    }
  });
});
