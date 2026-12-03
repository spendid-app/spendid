import { describe, expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import openApi from "../../client/openapi.json" with { type: "json" };

/** Pages of the site, in every language. */
const DOCS_DIRECTORY = join(import.meta.dir, "..", "docs");

/** A link to the explorer page and its fragment: `explorer#models/ErrorBody`. */
const EXPLORER_LINK = /explorer#([^"'\s)]+)/g;

type Operation = {
  tags?: string[];
};

type OpenApiDocument = {
  paths: Record<string, Record<string, Operation>>;
  components: {
    schemas: Record<string, unknown>;
  };
};

type ExplorerLink = {
  page: string;
  fragment: string;
};

/** Fragment of a tag in the explorer: its name in lower case, words joined by hyphens. */
function tagSlug(name: string): string {
  return name.toLowerCase().replaceAll(" ", "-");
}

function operationFragments(document: OpenApiDocument): string[] {
  return Object.entries(document.paths).flatMap(([path, operations]) =>
    Object.entries(operations).flatMap(([method, operation]) =>
      (operation.tags ?? []).map((tag) => `tag/${tagSlug(tag)}/${method.toUpperCase()}${path}`),
    ),
  );
}

function schemaFragments(document: OpenApiDocument): string[] {
  return Object.keys(document.components.schemas).map((name) => `models/${name}`);
}

function markdownPages(directory: string): string[] {
  return readdirSync(directory, {
    recursive: true,
    encoding: "utf8",
  })
    .filter((file) => file.endsWith(".md"))
    .map((file) => join(directory, file));
}

function explorerLinks(): ExplorerLink[] {
  return markdownPages(DOCS_DIRECTORY).flatMap((page) =>
    [...readFileSync(page, "utf8").matchAll(EXPLORER_LINK)].map((match) => ({
      page,
      fragment: match[1] ?? "",
    })),
  );
}

describe("links to the API explorer", () => {
  const document: OpenApiDocument = openApi;
  const fragments = new Set([...operationFragments(document), ...schemaFragments(document)]);
  const links = explorerLinks();

  test("the pages link to operations and schemas of the explorer", () => {
    expect(links.length).toBeGreaterThan(0);
  });

  test.each(links.map((link) => [link.fragment, link] as const))(
    "%s names an operation or a schema of the document",
    (_fragment, link) => {
      expect(fragments.has(link.fragment), `${link.page} links to an unknown fragment.`).toBe(true);
    },
  );
});
