import { describe, expect, test } from "bun:test";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { storedFiles } from "../support/media-rows";

describe("storedFiles", () => {
  test("lists no file before the storage folder exists", () => {
    expect(storedFiles(join(tmpdir(), "spendid-tests", crypto.randomUUID()))).toEqual([]);
  });

  test("throws when the folder cannot be read", () => {
    expect(() => storedFiles(fileURLToPath(import.meta.url))).toThrow("ENOTDIR");
  });
});
