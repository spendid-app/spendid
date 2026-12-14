import { isJsonObject } from "./json";

/** Minor-unit exponents of the ISO 4217 list, by currency code, plus its publication date. */
export interface IsoCurrencyList {
  /** Publication date of the list (`YYYY-MM-DD`), empty when the attribute is missing. */
  readonly published: string;
  /** Exponent of every currency that has a minor unit. */
  readonly exponents: ReadonlyMap<string, number>;
}

/** Currency table of `packages/fixtures/currencies.json`: exponents by currency code. */
export interface CurrencyTable {
  /** Codes in use, which must be those of the ISO list. */
  readonly currencies: ReadonlyMap<string, number>;
  /** Codes that ISO withdrew, kept so that stored amounts stay readable. */
  readonly withdrawn: ReadonlyMap<string, number>;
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
 * @param xml - Content of `list-one.xml`.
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

  return { published: PUBLISHED_PATTERN.exec(xml)?.[1] ?? "", exponents };
}

function parseExponents(file: unknown, field: keyof CurrencyTable): ReadonlyMap<string, number> {
  const currencies = isJsonObject(file) ? file[field] : undefined;

  if (!isJsonObject(currencies)) {
    throw new Error(`The currency table has no ${field} object.`);
  }

  const exponents = new Map<string, number>();

  for (const [code, exponent] of Object.entries(currencies)) {
    if (typeof exponent !== "number" || !Number.isInteger(exponent) || exponent < 0) {
      throw new Error(`The exponent of ${code} in the currency table is not a non-negative integer.`);
    }

    exponents.set(code, exponent);
  }

  return exponents;
}

/**
 * Reads the currency table of `packages/fixtures/currencies.json`.
 *
 * @returns The exponents of the codes in use and of the withdrawn ones.
 * @throws If the file has no `currencies` or no `withdrawn` object, or if an exponent is not a non-negative integer.
 */
export function parseCurrencyTable(json: string): CurrencyTable {
  const file: unknown = JSON.parse(json);

  return { currencies: parseExponents(file, "currencies"), withdrawn: parseExponents(file, "withdrawn") };
}

/**
 * Compares the ISO 4217 exponents with a currency table.
 *
 * The ISO list holds the codes in use only, so a withdrawn code is expected to be absent from it. One that the list
 * has again is reported as missing.
 *
 * @param iso - Exponents of the official list.
 * @param table - Table under test.
 * @returns The sorted differences, all empty when both sides agree.
 */
export function diffCurrencies(iso: ReadonlyMap<string, number>, table: CurrencyTable): CurrencyDiff {
  const { currencies } = table;
  const missing = [...iso.keys()].filter((code) => !currencies.has(code));
  const extra = [...currencies.keys()].filter((code) => !iso.has(code));
  const changed = [...iso.keys()].filter((code) => currencies.has(code) && iso.get(code) !== currencies.get(code));

  return { missing: missing.toSorted(), extra: extra.toSorted(), changed: changed.toSorted() };
}
