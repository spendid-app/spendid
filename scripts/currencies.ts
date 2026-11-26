import { isJsonObject } from "./oxlint-output";

/** Minor-unit exponents of the ISO 4217 list, by currency code, plus its publication date. */
export interface IsoCurrencyList {
  /** Publication date of the list (`YYYY-MM-DD`), empty when the attribute is missing. */
  readonly published: string;
  /** Exponent of every currency that has a minor unit. */
  readonly exponents: ReadonlyMap<string, number>;
}

/** Differences between the ISO 4217 list and a currency table. */
export interface CurrencyDiff {
  /** Codes in the ISO list but not in the table. */
  readonly missing: readonly string[];
  /** Codes in the table but not in the ISO list. */
  readonly extra: readonly string[];
  /** Codes present on both sides with a different exponent. */
  readonly changed: readonly string[];
}

const PUBLISHED_PATTERN = /<ISO_4217\s[^>]*Pblshd="([^"]*)"/u;
const ENTRY_PATTERN = /<CcyNtry>([\s\S]*?)<\/CcyNtry>/gu;
const CODE_PATTERN = /<Ccy>([A-Z]{3})<\/Ccy>/u;
const MINOR_UNITS_PATTERN = /<CcyMnrUnts>(\d+)<\/CcyMnrUnts>/u;

/**
 * Extracts the exponents from the XML of the ISO 4217 list one.
 *
 * The file is machine-generated with a fixed structure, so targeted patterns are enough. Entries without a numeric
 * minor unit (`N.A.`: precious metals, XDR, XXX…) are skipped, as in `CURRENCY_EXPONENTS`.
 *
 * @param xml Content of `list-one.xml`.
 * @returns The publication date and the exponents.
 * @throws If the file contains no currency with a minor unit.
 */
export function parseIsoList(xml: string): IsoCurrencyList {
  const exponents = new Map<string, number>();

  for (const [, entry = ""] of xml.matchAll(ENTRY_PATTERN)) {
    const code = CODE_PATTERN.exec(entry)?.[1];
    const minorUnits = MINOR_UNITS_PATTERN.exec(entry)?.[1];

    if (code !== undefined && minorUnits !== undefined) {
      exponents.set(code, Number(minorUnits));
    }
  }

  if (exponents.size === 0) {
    throw new Error("The ISO 4217 list contains no currency with a minor unit.");
  }

  return {
    published: PUBLISHED_PATTERN.exec(xml)?.[1] ?? "",
    exponents,
  };
}

/**
 * Reads the currency table of `packages/fixtures/currencies.json`.
 *
 * @param json Content of the file.
 * @returns The exponents by currency code.
 * @throws If the file has no `currencies` object, or if one of its exponents is not a non-negative integer.
 */
export function parseCurrencyTable(json: string): ReadonlyMap<string, number> {
  const file: unknown = JSON.parse(json);
  const currencies = isJsonObject(file) ? file["currencies"] : undefined;

  if (!isJsonObject(currencies)) {
    throw new Error("The currency table has no currencies object.");
  }

  const table = new Map<string, number>();

  for (const [code, exponent] of Object.entries(currencies)) {
    if (typeof exponent !== "number" || !Number.isInteger(exponent) || exponent < 0) {
      throw new Error(`The exponent of ${code} in the currency table is not a non-negative integer.`);
    }

    table.set(code, exponent);
  }

  return table;
}

/**
 * Compares the ISO 4217 exponents with a currency table.
 *
 * @param iso Exponents of the official list.
 * @param table Exponents of the table under test.
 * @returns The sorted differences, all empty when both sides agree.
 */
export function diffCurrencies(iso: ReadonlyMap<string, number>, table: ReadonlyMap<string, number>): CurrencyDiff {
  const missing = [...iso.keys()].filter((code) => !table.has(code));
  const extra = [...table.keys()].filter((code) => !iso.has(code));
  const changed = [...iso.keys()].filter((code) => table.has(code) && iso.get(code) !== table.get(code));

  return {
    missing: missing.toSorted(),
    extra: extra.toSorted(),
    changed: changed.toSorted(),
  };
}
