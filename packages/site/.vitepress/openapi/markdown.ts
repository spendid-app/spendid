/**
 * Fills the placeholder of the API reference page while its Markdown is parsed.
 *
 * Doing it in the Markdown renderer, rather than with a dynamic route, keeps the page a file like the others, whose
 * headings the outline, the anchors and the local search read.
 *
 * @module
 */

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { MarkdownRenderer } from "vitepress";
import { isOpenApiDocument } from "./document.ts";
import { renderApiReference } from "./reference.ts";

/** Comment that the reference replaces, alone on its line. */
const PLACEHOLDER = /^<!-- openapi-reference -->$/m;

/** OpenAPI document exported from the routes of the server, relative to this file. */
const OPENAPI_DOCUMENT = "../../../client/openapi.json";

function readReference(): string {
  const path = fileURLToPath(new URL(OPENAPI_DOCUMENT, import.meta.url));
  const document: unknown = JSON.parse(readFileSync(path, "utf8"));

  if (!isOpenApiDocument(document)) {
    throw new Error(`The file ${path} is not an OpenAPI document.`);
  }

  return renderApiReference(document);
}

/**
 * Puts the reference of the exported OpenAPI document in place of the placeholder of a page.
 *
 * @param source - Markdown of a page.
 * @returns The Markdown with the reference, or unchanged without a placeholder.
 * @throws {Error} The exported file cannot be read as an OpenAPI document.
 */
export function insertApiReference(source: string): string {
  return PLACEHOLDER.test(source) ? source.replace(PLACEHOLDER, readReference) : source;
}

/**
 * Markdown plugin that inserts the API reference before the page is parsed.
 *
 * @param md - Markdown renderer of VitePress, used for the pages and for the search index.
 */
export function apiReferencePlugin(md: MarkdownRenderer): void {
  md.core.ruler.before("normalize", "api_reference", (state) => {
    state.src = insertApiReference(state.src);
  });
}
