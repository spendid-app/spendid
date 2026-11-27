import { writeFileSync } from "node:fs";
import { basename, join } from "node:path";

import { readSettlementDocument, readSplitDocument } from "./documents";
import type { FixtureDocument } from "./fixtures";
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

/** A fixture file with the outcome the oracle gives for each case, and how many cases it changed. */
type OracleComparison<Case> = {
  readonly document: FixtureDocument<Case>;
  readonly differences: number;
};

function compareWithOracle<Case extends NamedCase>(
  path: string,
  document: FixtureDocument<Case>,
  oracle: (fixture: Case) => unknown,
): OracleComparison<Case> {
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

  process.stdout.write(`${file}: ${document.cases.length} case(s), ${differences} difference(s) with the oracle.\n`);

  return {
    document: {
      ...document,
      cases,
    },
    differences,
  };
}

function rewriteIfChanged<Case>(path: string, comparison: OracleComparison<Case>): void {
  if (comparison.differences > 0) {
    writeFileSync(path, `${JSON.stringify(comparison.document, null, JSON_INDENT)}\n`);
  }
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
  const split = compareWithOracle(splitPath, readSplitDocument(splitPath), splitOracle);
  const settlement = compareWithOracle(settlementPath, readSettlementDocument(settlementPath), settlementOracle);

  if (write) {
    rewriteIfChanged(splitPath, split);
    rewriteIfChanged(settlementPath, settlement);

    return 0;
  }

  return split.differences + settlement.differences === 0 ? 0 : 1;
}

if (import.meta.main) {
  process.exit(main(process.argv.slice(2)));
}
