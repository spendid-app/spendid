import { readdirSync } from "node:fs";
import { basename, join } from "node:path";

import { readSettlementDocument, readSplitDocument, readSyncScenario } from "./oracle/documents";
import type { FixtureDocument, SettlementCase, SplitCase } from "./oracle/fixtures";
import type { SyncScenario } from "./oracle/sync-scenario";

export type * from "./oracle/fixtures";
export type * from "./oracle/sync-scenario";

const SYNC_DIRECTORY = join(import.meta.dir, "sync");

/** A synchronization scenario and the name of its file. */
export type ScenarioFile = {
  /** Name of the file, without its extension. */
  readonly file: string;
  readonly scenario: SyncScenario;
};

/**
 * Reads the split cases of `split.json`, checked against their JSON Schema.
 *
 * @throws {Error} If the file is not valid JSON or does not match the schema; the message names the file.
 */
export function splitDocuments(): FixtureDocument<SplitCase> {
  return readSplitDocument(join(import.meta.dir, "split.json"));
}

/**
 * Reads the settlement cases of `settlement.json`, checked against their JSON Schema.
 *
 * @throws {Error} If the file is not valid JSON or does not match the schema; the message names the file.
 */
export function settlementDocuments(): FixtureDocument<SettlementCase> {
  return readSettlementDocument(join(import.meta.dir, "settlement.json"));
}

/**
 * Reads the synchronization scenarios of `sync/`, checked against their JSON Schema, in the order of their file names.
 *
 * @throws {Error} If a file is not valid JSON or does not match the schema; the message names the file.
 */
export function syncScenarios(): ScenarioFile[] {
  return readdirSync(SYNC_DIRECTORY)
    .filter((file) => file.endsWith(".json"))
    .toSorted()
    .map((file) => ({
      file: basename(file, ".json"),
      scenario: readSyncScenario(join(SYNC_DIRECTORY, file)),
    }));
}
