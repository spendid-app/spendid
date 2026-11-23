import { CURRENCY_EXPONENTS } from "@spendid/core";

import { ISO_4217_FETCH_TIMEOUT_MS, ISO_4217_LIST_URL } from "./config";
import { diffCurrencies, parseIsoList } from "./currencies";

/**
 * Downloads the official ISO 4217 list, compares it with `CURRENCY_EXPONENTS` and sets the exit
 * code to 1 on any difference, so that a scheduled workflow flags an outdated table.
 */
async function main(): Promise<void> {
  const response = await fetch(ISO_4217_LIST_URL, {
    signal: AbortSignal.timeout(ISO_4217_FETCH_TIMEOUT_MS),
  });

  if (!response.ok) {
    throw new Error(`Downloading ${ISO_4217_LIST_URL} failed with HTTP status ${response.status}.`);
  }

  const list = parseIsoList(await response.text());
  const diff = diffCurrencies(list.exponents, CURRENCY_EXPONENTS);
  const problems = [
    ...diff.missing.map((code) => `${code}: in the ISO list, missing from the table.`),
    ...diff.extra.map((code) => `${code}: in the table, absent from the ISO list.`),
    ...diff.changed.map(
      (code) =>
        `${code}: exponent ${CURRENCY_EXPONENTS.get(code)} in the table, ${list.exponents.get(code)} in the ISO list.`,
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

  process.stdout.write(
    `${list.exponents.size} currencies match the ISO 4217 list published on ${list.published}.\n`,
  );
}

await main();
