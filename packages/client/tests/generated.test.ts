import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { createClient } from "@hey-api/openapi-ts";
import { GENERATED_PATH, generationConfig } from "../generation";

/** Generating the client parses the whole document and writes every file. */
const GENERATION_TIMEOUT_MS = 30_000;

/** Reads every file under a folder, by its path relative to that folder. */
function readTree(root: string): ReadonlyMap<string, string> {
  const entries = readdirSync(root, {
    recursive: true,
    withFileTypes: true,
  });

  return new Map(
    entries
      .filter((entry) => entry.isFile())
      .map((entry) => {
        const path = join(entry.parentPath, entry.name);

        return [relative(root, path).replaceAll("\\", "/"), readFileSync(path, "utf8")];
      }),
  );
}

describe("generated TypeScript client", () => {
  const freshPath = mkdtempSync(join(tmpdir(), "spendid-client-"));

  afterAll(() => {
    rmSync(freshPath, {
      recursive: true,
      force: true,
    });
  });

  test(
    "src/generated is the generation of openapi.json (run `bun run client:generate`)",
    async () => {
      await createClient(generationConfig(freshPath));

      expect(Object.fromEntries(readTree(GENERATED_PATH))).toEqual(Object.fromEntries(readTree(freshPath)));
    },
    GENERATION_TIMEOUT_MS,
  );
});
