import { describe, expect, test } from "bun:test";
import { join } from "node:path";

import { REPO_ROOT, ROOT_MANIFEST_FILE, SITE_DOCS_DIRECTORY, SITE_LANGUAGES } from "./config";
import { isJsonObject } from "./json";

const PAGE = "development/architecture.md";

const NPM_SECTIONS = ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"];

const DART_SECTIONS = ["dependencies", "dev_dependencies"];

const NPM_LINK = /\(https:\/\/www\.npmjs\.com\/package\/([^)]+)\)/g;

const PUB_LINK = /\(https:\/\/pub\.dev\/packages\/([^)]+)\)/g;

function entriesOf(value: unknown): [string, unknown][] {
  return isJsonObject(value) ? Object.entries(value) : [];
}

function sortedSet(names: Iterable<string>): string[] {
  return [...new Set(names)].toSorted();
}

async function manifests(pattern: string): Promise<string[]> {
  return Array.fromAsync(new Bun.Glob(pattern).scan({ cwd: REPO_ROOT }));
}

async function npmDependencies(): Promise<string[]> {
  const paths = [ROOT_MANIFEST_FILE, ...(await manifests("packages/*/package.json"))];
  const read = await Promise.all(paths.map((path): Promise<unknown> => Bun.file(join(REPO_ROOT, path)).json()));

  return sortedSet(
    read.flatMap((manifest) =>
      NPM_SECTIONS.flatMap((section) =>
        entriesOf(isJsonObject(manifest) ? manifest[section] : undefined)
          .filter(([, version]) => !String(version).startsWith("workspace:"))
          .map(([name]) => name),
      ),
    ),
  );
}

async function dartDependencies(): Promise<string[]> {
  const paths = ["pubspec.yaml", ...(await manifests("packages/*/pubspec.yaml"))];
  const read = await Promise.all(
    paths.map(async (path): Promise<unknown> => Bun.YAML.parse(await Bun.file(join(REPO_ROOT, path)).text())),
  );
  const own = new Set(read.map((pubspec) => (isJsonObject(pubspec) ? pubspec["name"] : undefined)));

  return sortedSet(
    read.flatMap((pubspec) =>
      DART_SECTIONS.flatMap((section) =>
        entriesOf(isJsonObject(pubspec) ? pubspec[section] : undefined)
          // A version is a string: the Flutter SDK packages are maps.
          .filter(([name, version]) => typeof version === "string" && !own.has(name))
          .map(([name]) => name),
      ),
    ),
  );
}

function linkedNames(page: string, link: RegExp): string[] {
  return sortedSet(Array.from(page.matchAll(link), (match) => match[1] ?? ""));
}

describe("direct dependencies listed by the architecture page", () => {
  for (const language of SITE_LANGUAGES) {
    test(`are those of the manifests, in ${language}`, async () => {
      const page = await Bun.file(join(REPO_ROOT, SITE_DOCS_DIRECTORY, language, PAGE)).text();

      expect(linkedNames(page, NPM_LINK)).toEqual(await npmDependencies());
      expect(linkedNames(page, PUB_LINK)).toEqual(await dartDependencies());
    });
  }
});
