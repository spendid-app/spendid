import { readFileSync } from "node:fs";

import { CURRENCIES_FIXTURE_FILE, ISO_4217_FETCH_TIMEOUT_MS, ISO_4217_LIST_URL } from "./config";
import {
  type CurrencyDiff,
  diffCurrencies,
  type IsoCurrencyList,
  parseCurrencyTable,
  parseIsoList,
} from "./currencies";

async function downloadIsoList(): Promise<IsoCurrencyList> {
  const response = await fetch(ISO_4217_LIST_URL, {
    signal: AbortSignal.timeout(ISO_4217_FETCH_TIMEOUT_MS),
  });

  if (!response.ok) {
    throw new Error(`Downloading ${ISO_4217_LIST_URL} failed with HTTP status ${response.status}.`);
  }

  return parseIsoList(await response.text());
}

function describeDifferences(
  diff: CurrencyDiff,
  table: ReadonlyMap<string, number>,
  iso: ReadonlyMap<string, number>,
): string[] {
  return [
    ...diff.missing.map((code) => `${code}: in the ISO list, missing from the table.`),
    ...diff.extra.map(
      (code) => `${code}: in the table, absent from the ISO list. Move it to the withdrawn list, never remove it.`,
    ),
    ...diff.changed.map(
      (code) => `${code}: exponent ${table.get(code)} in the table, ${iso.get(code)} in the ISO list.`,
    ),
  ];
}

async function main(): Promise<void> {
  const list = await downloadIsoList();
  const table = parseCurrencyTable(readFileSync(CURRENCIES_FIXTURE_FILE, "utf8"));
  const problems = describeDifferences(diffCurrencies(list.exponents, table), table.currencies, list.exponents);

  if (problems.length > 0) {
    problems.push(
      `${problems.length} difference(s) with the ISO 4217 list published on ${list.published}. Update packages/fixtures/currencies.json and the table of packages/core/src/money/currencies.ts.`,
    );
    process.stderr.write(problems.join("\n") + "\n");
    process.exitCode = 1;

    return;
  }

  process.stdout.write(`${list.exponents.size} currencies match the ISO 4217 list published on ${list.published}.\n`);
}

await main();
