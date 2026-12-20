import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { sqliteFilePath } from "../../src/utils/sqlite-url";

const ENV_EXAMPLE = new URL("../../.env.example", import.meta.url);

type PathCase = readonly [url: string, posixPath: string | undefined, windowsPath: string | undefined];

const ACCEPTED: readonly PathCase[] = [
  ["sqlite:///tmp/spendid-dev.db", "/tmp/spendid-dev.db", "\\tmp\\spendid-dev.db"],
  ["sqlite:///data/spendid.db", "/data/spendid.db", "\\data\\spendid.db"],
  ["sqlite:///spendid.db", "/spendid.db", "\\spendid.db"],
  ["sqlite:/data/spendid.db", "/data/spendid.db", "\\data\\spendid.db"],
  ["sqlite://localhost/data/spendid.db", "/data/spendid.db", "\\data\\spendid.db"],
  ["sqlite:///data/my%20spendid.db", "/data/my spendid.db", "\\data\\my spendid.db"],
  ["SQLITE:///data/spendid.db", "/data/spendid.db", "\\data\\spendid.db"],
  ["sqlite:///C:/data/spendid.db", "/C:/data/spendid.db", "C:\\data\\spendid.db"],
  ["sqlite://C:/data/spendid.db", "/C:/data/spendid.db", "C:\\data\\spendid.db"],
  ["sqlite://server/share/spendid.db", undefined, "\\\\server\\share\\spendid.db"],
];

const UNUSABLE: readonly string[] = [
  "sqlite:",
  "sqlite://",
  "sqlite:///",
  "sqlite:///data/",
  "sqlite:///C:/data/",
  "sqlite:spendid.db",
  "sqlite:./spendid.db",
  "sqlite:///data/a%2Fspendid.db",
  "sqlite://user:password@server/share/spendid.db",
  "sqlite://[",
];

describe("sqliteFilePath", () => {
  test.each(ACCEPTED)("reads the path of %s on Linux and macOS", (url, posixPath) => {
    expect(sqliteFilePath(url, false)).toBe(posixPath);
  });

  test.each(ACCEPTED)("reads the path of %s on Windows", (url, _posixPath, windowsPath) => {
    expect(sqliteFilePath(url, true)).toBe(windowsPath);
  });

  test.each(UNUSABLE)("finds no file in %s on any system", (url) => {
    expect(sqliteFilePath(url, false)).toBeUndefined();
    expect(sqliteFilePath(url, true)).toBeUndefined();
  });

  test("finds a file in the DATABASE_URL of .env.example on every system", () => {
    const url = /^DATABASE_URL=(.*)$/m.exec(readFileSync(ENV_EXAMPLE, "utf8"))?.[1]?.trim() ?? "";

    expect(sqliteFilePath(url, false)).toBeDefined();
    expect(sqliteFilePath(url, true)).toBeDefined();
  });
});
