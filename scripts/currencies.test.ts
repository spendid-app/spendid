import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { CURRENCIES_FIXTURE_FILE } from "./config";
import { diffCurrencies, parseCurrencyTable, parseIsoList } from "./currencies";

const XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<ISO_4217 Pblshd="2026-09-17">
  <CcyTbl>
    <CcyNtry><CtryNm>FRANCE</CtryNm><CcyNm>Euro</CcyNm><Ccy>EUR</Ccy><CcyNbr>978</CcyNbr><CcyMnrUnts>2</CcyMnrUnts></CcyNtry>
    <CcyNtry><CtryNm>GERMANY</CtryNm><CcyNm>Euro</CcyNm><Ccy>EUR</Ccy><CcyNbr>978</CcyNbr><CcyMnrUnts>2</CcyMnrUnts></CcyNtry>
    <CcyNtry><CtryNm>JAPAN</CtryNm><CcyNm>Yen</CcyNm><Ccy>JPY</Ccy><CcyNbr>392</CcyNbr><CcyMnrUnts>0</CcyMnrUnts></CcyNtry>
    <CcyNtry><CtryNm>CHILE</CtryNm><CcyNm>Unidad de Fomento</CcyNm><Ccy>CLF</Ccy><CcyNbr>990</CcyNbr><CcyMnrUnts>4</CcyMnrUnts></CcyNtry>
    <CcyNtry><CtryNm>ZZ</CtryNm><CcyNm>Gold</CcyNm><Ccy>XAU</Ccy><CcyNbr>959</CcyNbr><CcyMnrUnts>N.A.</CcyMnrUnts></CcyNtry>
    <CcyNtry><CtryNm>ANTARCTICA</CtryNm><CcyNm>No universal currency</CcyNm></CcyNtry>
  </CcyTbl>
</ISO_4217>`;

describe("parseIsoList", () => {
  test("reads the publication date and the currencies that have a minor unit", () => {
    const list = parseIsoList(XML);

    expect(list.published).toBe("2026-09-17");
    expect(Object.fromEntries(list.exponents)).toEqual({ CLF: 4, EUR: 2, JPY: 0 });
  });

  test("rejects a file without any currency", () => {
    expect(() => parseIsoList("<ISO_4217></ISO_4217>")).toThrow(
      "The ISO 4217 list contains no currency with a minor unit.",
    );
  });
});

describe("diffCurrencies", () => {
  const iso = new Map([
    ["EUR", 2],
    ["JPY", 0],
    ["CLF", 4],
  ]);

  test("reports nothing when both sides agree", () => {
    expect(diffCurrencies(iso, { currencies: new Map(iso), withdrawn: new Map() })).toEqual({
      missing: [],
      extra: [],
      changed: [],
    });
  });

  test("accepts a withdrawn code that the ISO list no longer has", () => {
    const table = { currencies: new Map(iso), withdrawn: new Map([["ZZW", 2]]) };

    expect(diffCurrencies(iso, table)).toEqual({ missing: [], extra: [], changed: [] });
  });

  test("reports a withdrawn code that the ISO list has again", () => {
    const table = {
      currencies: new Map([
        ["EUR", 2],
        ["JPY", 0],
      ]),
      withdrawn: new Map([["CLF", 4]]),
    };

    expect(diffCurrencies(iso, table)).toEqual({ missing: ["CLF"], extra: [], changed: [] });
  });

  test("reports missing, extra and changed currencies, sorted", () => {
    const table = new Map([
      ["EUR", 3],
      ["JPY", 0],
      ["XYZ", 2],
      ["ABC", 2],
    ]);

    expect(diffCurrencies(iso, { currencies: table, withdrawn: new Map() })).toEqual({
      missing: ["CLF"],
      extra: ["ABC", "XYZ"],
      changed: ["EUR"],
    });
  });
});

describe("parseCurrencyTable", () => {
  test("reads the exponents of the current and withdrawn currencies", () => {
    const table = parseCurrencyTable(
      JSON.stringify({ description: "Test table.", currencies: { EUR: 2, JPY: 0 }, withdrawn: { ZZW: 3 } }),
    );

    expect(Object.fromEntries(table.currencies)).toEqual({ EUR: 2, JPY: 0 });
    expect(Object.fromEntries(table.withdrawn)).toEqual({ ZZW: 3 });
  });

  test("reads the table of the fixtures", () => {
    const table = parseCurrencyTable(readFileSync(CURRENCIES_FIXTURE_FILE, "utf8"));

    expect(table.currencies.get("EUR")).toBe(2);
  });

  test.each([
    ["a file that is not an object", "[]", "currencies"],
    ["a file without a currencies object", JSON.stringify({ currencies: [], withdrawn: {} }), "currencies"],
    ["a file without a withdrawn object", JSON.stringify({ currencies: {} }), "withdrawn"],
  ])("rejects %s", (_title, json, field) => {
    expect(() => parseCurrencyTable(json)).toThrow(`The currency table has no ${field} object.`);
  });

  test.each([
    ["a string", "2"],
    ["a fraction", 1.5],
    ["a negative number", -1],
  ])("rejects an exponent written as %s", (_title, exponent) => {
    for (const file of [
      { currencies: { EUR: exponent }, withdrawn: {} },
      { currencies: {}, withdrawn: { EUR: exponent } },
    ]) {
      expect(() => parseCurrencyTable(JSON.stringify(file))).toThrow(
        "The exponent of EUR in the currency table is not a non-negative integer.",
      );
    }
  });
});
