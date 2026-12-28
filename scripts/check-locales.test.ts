import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { findLocaleProblems } from "./check-locales";
import { LOCALE_DIRECTORIES, REPO_ROOT, SERVER_LOCALE_DIRECTORY, SOURCE_LOCALE_FILE } from "./config";

const WEB_DIRECTORIES = LOCALE_DIRECTORIES.filter((directory) => directory !== SERVER_LOCALE_DIRECTORY);
const SOURCE = { home: { title: "Home of {name}" } };
const WEB_SOURCE = { ...SOURCE, groups: "{count, plural, one {# group} other {# groups}}" };

let root = "";

async function writeLocale(directory: string, file: string, texts: unknown): Promise<void> {
  await writeFile(join(root, directory, file), JSON.stringify(texts));
}

async function writeFrench(directory: string, texts: unknown): Promise<void> {
  await writeLocale(directory, "fr-FR.json", texts);
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "spendid-locales-"));

  for (const directory of LOCALE_DIRECTORIES) {
    await mkdir(join(root, directory), { recursive: true });
    await writeLocale(directory, SOURCE_LOCALE_FILE, directory === SERVER_LOCALE_DIRECTORY ? SOURCE : WEB_SOURCE);
  }
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe.each([...LOCALE_DIRECTORIES])("findLocaleProblems in %s", (directory) => {
  test("accepts a partial translation that keeps the arguments", async () => {
    await writeFrench(directory, { home: { title: "Accueil de {name}" } });

    expect(findLocaleProblems(root)).toEqual([]);
  });

  test.each([
    ["a key that English lacks", { home: { gone: "Parti" } }, "home.gone does not exist"],
    ["an empty text", { home: { title: " " } }, "home.title is empty"],
    ["a brace never closed", { home: { title: "Accueil de {name" } }, "home.title is not a valid ICU message"],
    ["a brace too many", { home: { title: "Accueil de {name}}" } }, "home.title has a brace"],
    ["a renamed argument", { home: { title: "Accueil de {nom}" } }, "home.title has other arguments"],
  ])("rejects %s", async (_case, french, message) => {
    await writeFrench(directory, french);

    expect(findLocaleProblems(root)).toEqual([
      { file: `${directory}/fr-FR.json`, message: expect.stringContaining(message) },
    ]);
  });
});

describe.each(WEB_DIRECTORIES)("findLocaleProblems on the plurals of %s", (directory) => {
  test("accepts the branches that the language needs, whatever those of English", async () => {
    await writeFrench(directory, { groups: "{count, plural, =0 {Aucun groupe} one {# groupe} other {# groupes}}" });

    expect(findLocaleProblems(root)).toEqual([]);
  });

  test.each([
    ["a plural written with |", "{count} groupe | {count} groupes", "groups has other arguments"],
    ["an empty branch", "{count, plural, one {# groupe} other { }}", "groups has an empty branch"],
    [
      "a number sign quoted by an apostrophe",
      "{count, plural, one {# groupe} other {'# groupes'}}",
      "shows a # as written",
    ],
    ["a plural without its other branch", "{count, plural, one {# groupe}}", "groups is not a valid ICU message"],
    ["a branch that French never chooses", "{count, plural, zero {Aucun} other {#}}", "plural category zero"],
  ])("rejects %s", async (_case, groups, message) => {
    await writeFrench(directory, { groups });

    expect(findLocaleProblems(root)).toEqual([
      { file: `${directory}/fr-FR.json`, message: expect.stringContaining(message) },
    ]);
  });

  test("rejects an English text that does not parse", async () => {
    await writeLocale(directory, SOURCE_LOCALE_FILE, { home: { title: "{count, plural, one {#}}" } });

    expect(findLocaleProblems(root)).toEqual([
      { file: `${directory}/${SOURCE_LOCALE_FILE}`, message: expect.stringContaining("home.title is not a valid") },
    ]);
  });
});

test("rejects a plural in a text of the server, which would show it as written", async () => {
  await writeFrench(SERVER_LOCALE_DIRECTORY, { home: { title: "{name, plural, other {Accueil}}" } });

  expect(findLocaleProblems(root)).toEqual([
    { file: `${SERVER_LOCALE_DIRECTORY}/fr-FR.json`, message: expect.stringContaining("home.title uses more than") },
  ]);
});

test("the translated texts of the repository follow their English source", () => {
  expect(findLocaleProblems(REPO_ROOT)).toEqual([]);
});
