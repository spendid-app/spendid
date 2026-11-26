import { readFileSync } from "node:fs";

import { CURRENCIES_FIXTURE_FILE, ISO_4217_FETCH_TIMEOUT_MS, ISO_4217_LIST_URL } from "./config";
import { diffCurrencies, parseIsoList } from "./currencies";

type CurrenciesFile = {
  readonly currencies: Readonly<Record<string, number>>;
};

async function main(): Promise<void> {
  const response = await fetch(ISO_4217_LIST_URL, {
    signal: AbortSignal.timeout(ISO_4217_FETCH_TIMEOUT_MS),
  });

  if (!response.ok) {
    throw new Error(`Downloading ${ISO_4217_LIST_URL} failed with HTTP status ${response.status}.`);
  }

  const list = parseIsoList(await response.text());
  const file = JSON.parse(readFileSync(CURRENCIES_FIXTURE_FILE, "utf8")) as CurrenciesFile;
  const table = new Map(Object.entries(file.currencies));
  const diff = diffCurrencies(list.exponents, table);
  const problems = [
    ...diff.missing.map((code) => `${code}: in the ISO list, missing from the table.`),
    ...diff.extra.map((code) => `${code}: in the table, absent from the ISO list.`),
    ...diff.changed.map(
      (code) => `${code}: exponent ${table.get(code)} in the table, ${list.exponents.get(code)} in the ISO list.`,
    ),
  ];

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
