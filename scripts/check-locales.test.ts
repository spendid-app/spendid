import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { findLocaleProblems } from "./check-locales";
import { LOCALE_DIRECTORIES, REPO_ROOT, SOURCE_LOCALE_FILE } from "./config";

const SOURCE = { home: { title: "Home", count: "{count} group | {count} groups" }, email: "me{'@'}example.com" };

let root = "";

async function writeFrench(directory: string, french: unknown): Promise<void> {
  await writeFile(join(root, directory, "fr-FR.json"), JSON.stringify(french));
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "spendid-locales-"));

  for (const directory of LOCALE_DIRECTORIES) {
    await mkdir(join(root, directory), { recursive: true });
    await writeFile(join(root, directory, SOURCE_LOCALE_FILE), JSON.stringify(SOURCE));
  }
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe.each([...LOCALE_DIRECTORIES])("findLocaleProblems in %s", (directory) => {
  test("accepts a partial translation that keeps the parameters and the plural forms", async () => {
    await writeFrench(directory, { home: { count: "{count} groupe | {count} groupes" }, email: "moi{'@'}example.com" });

    expect(findLocaleProblems(root)).toEqual([]);
  });

  test.each([
    ["a key that English lacks", { home: { gone: "Parti" } }, "home.gone does not exist"],
    ["an empty text", { home: { title: " " } }, "home.title is empty"],
    [
      "a renamed parameter",
      { home: { count: "{nombre} groupe | {nombre} groupes" } },
      "home.count has other parameters",
    ],
    ["a missing plural form", { home: { count: "{count} groupes" } }, "home.count has another number of plural forms"],
  ])("rejects %s", async (_case, french, message) => {
    await writeFrench(directory, french);

    expect(findLocaleProblems(root)).toEqual([
      { file: `${directory}/fr-FR.json`, message: expect.stringContaining(message) },
    ]);
  });
});

test("the translated texts of the repository follow their English source", () => {
  expect(findLocaleProblems(REPO_ROOT)).toEqual([]);
});
