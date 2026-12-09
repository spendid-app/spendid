import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { settlementDocuments, splitDocuments, syncScenarios } from "../index";
import { readSettlementDocument, readSplitDocument, readSyncScenario } from "../oracle/documents";

describe("the readers of the package", () => {
  test("read the split cases", () => {
    expect(splitDocuments().cases.length).toBeGreaterThan(0);
  });

  test("read the settlement cases", () => {
    expect(settlementDocuments().cases.length).toBeGreaterThan(0);
  });

  test("read every synchronization scenario, in the order of their file names, each with its file name", () => {
    const files = syncScenarios().map(({ file }) => file);

    expect(files.length).toBeGreaterThan(0);
    expect(files).toEqual(files.toSorted());
    expect(files).toContain("backup-restore");
  });
});

describe("an invalid file", () => {
  let directory = "";

  beforeAll(() => {
    directory = mkdtempSync(join(tmpdir(), "fixtures-reader-"));
  });

  afterAll(() => {
    rmSync(directory, {
      recursive: true,
      force: true,
    });
  });

  function invalidFile(name: string, content: string): string {
    const path = join(directory, name);

    writeFileSync(path, content);

    return path;
  }

  test.each([
    ["split-invalid.json", readSplitDocument],
    ["settlement-invalid.json", readSettlementDocument],
    ["scenario-invalid.json", readSyncScenario],
  ] as const)("makes the reader of %s throw with the file name when it does not match its schema", (name, read) => {
    const path = invalidFile(name, JSON.stringify({ description: 1 }));

    expect(() => read(path)).toThrow(name);
  });
});
