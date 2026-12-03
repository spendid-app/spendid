import { readdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";

import { readSettlementDocument, readSplitDocument, readSyncScenario } from "./documents";
import type { FixtureDocument } from "./fixtures";
import { settlementOracle } from "./settlement";
import { splitOracle } from "./split";
import { syncOracle } from "./sync";

/** Directory of the committed fixture files. */
export const FIXTURES_DIRECTORY: string = join(import.meta.dir, "..");

/** Folder of the synchronization scenarios, under the fixtures directory. */
export const SYNC_FOLDER = "sync";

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

function writeJson(path: string, value: unknown): void {
  writeFileSync(path, `${JSON.stringify(value, null, JSON_INDENT)}\n`);
}

function rewriteIfChanged<Case>(path: string, comparison: OracleComparison<Case>): void {
  if (comparison.differences > 0) {
    writeJson(path, comparison.document);
  }
}

/**
 * Lists the synchronization scenarios of a fixtures directory.
 *
 * @param directory - The directory that holds the folder of the scenarios.
 * @returns The path of every JSON file of the folder, sorted by name.
 */
export function syncScenarioPaths(directory: string): string[] {
  const folder = join(directory, SYNC_FOLDER);

  return readdirSync(folder)
    .filter((file) => file.endsWith(".json"))
    .toSorted()
    .map((file) => join(folder, file));
}

/**
 * Compares the expected outcome of a synchronization scenario with the oracle; with `write`, replaces it if it differs.
 *
 * @returns 1 when the scenario differs from the oracle, 0 otherwise.
 */
function compareScenarioWithOracle(path: string, write: boolean): number {
  const scenario = readSyncScenario(path);
  const expected = syncOracle(scenario);
  const differs = !Bun.deepEquals(expected, scenario.expected, true);
  const file = `${SYNC_FOLDER}/${basename(path)}`;

  process.stdout.write(`${file}: ${differs ? 1 : 0} difference(s) with the oracle.\n`);

  if (differs) {
    process.stderr.write(
      `${file}: the expected outcome of "${scenario.name}" differs from the one the oracle gives.\n`,
    );
  }

  if (differs && write) {
    writeJson(path, {
      ...scenario,
      expected,
    });
  }

  return differs ? 1 : 0;
}

/**
 * Compares the expected outcome of every fixture case with the oracle; with `--write`, replaces those that differ.
 *
 * @param args - The command-line arguments: `--write` or nothing.
 * @param directory - The directory that holds `split.json`, `settlement.json` and the folder of the synchronization
 *   scenarios.
 * @returns The process exit code: 0 when every case agrees with the oracle or was rewritten, 1 otherwise.
 */
export function main(args: readonly string[], directory: string = FIXTURES_DIRECTORY): number {
  const write = args.includes(WRITE_FLAG);
  const splitPath = join(directory, "split.json");
  const settlementPath = join(directory, "settlement.json");
  const split = compareWithOracle(splitPath, readSplitDocument(splitPath), splitOracle);
  const settlement = compareWithOracle(settlementPath, readSettlementDocument(settlementPath), settlementOracle);
  const scenarioDifferences = syncScenarioPaths(directory).reduce(
    (sum, path) => sum + compareScenarioWithOracle(path, write),
    0,
  );

  if (write) {
    rewriteIfChanged(splitPath, split);
    rewriteIfChanged(settlementPath, settlement);

    return 0;
  }

  return split.differences + settlement.differences + scenarioDifferences === 0 ? 0 : 1;
}

if (import.meta.main) {
  process.exit(main(process.argv.slice(2)));
}
