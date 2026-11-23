import { CURRENCY_CODES, getCurrencyExponent } from "@spendid/core";

import { ISO_4217_FETCH_TIMEOUT_MS, ISO_4217_LIST_URL } from "./config";
import { diffCurrencies, parseIsoList } from "./currencies";

/**
 * Downloads the official ISO 4217 list and sets the exit code to 1 if it differs from the table of `core`.
 *
 * A scheduled workflow runs it to flag an outdated table.
 */
async function main(): Promise<void> {
  const response = await fetch(ISO_4217_LIST_URL, {
    signal: AbortSignal.timeout(ISO_4217_FETCH_TIMEOUT_MS),
  });

  if (!response.ok) {
    throw new Error(`Downloading ${ISO_4217_LIST_URL} failed with HTTP status ${response.status}.`);
  }

  const list = parseIsoList(await response.text());
  const table = new Map(CURRENCY_CODES.map((code) => [code, getCurrencyExponent(code)]));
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
      `${problems.length} difference(s) with the ISO 4217 list published on ${list.published}. Update packages/core/src/money/currencies.ts.`,
    );
    process.stderr.write(problems.join("\n") + "\n");
    process.exitCode = 1;

    return;
  }

  process.stdout.write(`${list.exponents.size} currencies match the ISO 4217 list published on ${list.published}.\n`);
}

await main();
