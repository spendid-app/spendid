import { readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";

import type { FixtureDocument, SettlementCase, SplitCase } from "./fixtures";
import { settlementOracle } from "./settlement";
import { splitOracle } from "./split";

/** Directory of the committed fixture files. */
export const FIXTURES_DIRECTORY: string = join(import.meta.dir, "..");

const WRITE_FLAG = "--write";

const JSON_INDENT = 2;

type NamedCase = {
  readonly name: string;
  readonly expected: unknown;
};

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, "utf8"));
}

function checkFile<Case extends NamedCase>(
  path: string,
  document: FixtureDocument<Case>,
  oracle: (fixture: Case) => unknown,
  write: boolean,
): number {
  const file = basename(path);
  let differences = 0;
  const cases = document.cases.map((fixture) => {
    const expected = oracle(fixture);

    if (Bun.deepEquals(expected, fixture.expected, true)) {
      return fixture;
    }

    differences += 1;
    process.stderr.write(
      `${file}: "${fixture.name}" expects ${JSON.stringify(fixture.expected)}, the oracle gives ${JSON.stringify(expected)}.\n`,
    );

    return {
      ...fixture,
      expected,
    };
  });

  if (write && differences > 0) {
    const updated = {
      ...document,
      cases,
    };

    writeFileSync(path, `${JSON.stringify(updated, null, JSON_INDENT)}\n`);
  }

  process.stdout.write(`${file}: ${document.cases.length} case(s), ${differences} difference(s) with the oracle.\n`);

  return differences;
}

/**
 * Compares the expected outcome of every fixture case with the oracle; with `--write`, replaces those that differ.
 *
 * @param args - The command-line arguments: `--write` or nothing.
 * @param directory - The directory that holds `split.json` and `settlement.json`.
 * @returns The process exit code: 0 when every case agrees with the oracle or was rewritten, 1 otherwise.
 */
export function main(args: readonly string[], directory: string = FIXTURES_DIRECTORY): number {
  const write = args.includes(WRITE_FLAG);
  const splitPath = join(directory, "split.json");
  const settlementPath = join(directory, "settlement.json");
  const differences =
    checkFile(splitPath, readJson(splitPath) as FixtureDocument<SplitCase>, splitOracle, write) +
    checkFile(settlementPath, readJson(settlementPath) as FixtureDocument<SettlementCase>, settlementOracle, write);

  return differences === 0 || write ? 0 : 1;
}

if (import.meta.main) {
  process.exit(main(process.argv.slice(2)));
}
