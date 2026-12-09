import { randomBytes } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { composeServer } from "../compose";
import { API_PREFIX, OPENAPI_DOC_PATH } from "../utils/openapi";
import { readVars } from "../utils/vars";
import type { Vars } from "../utils/vars";
import { openOfflineDatabase } from "./offline-database";

/** File that the OpenAPI document is exported to, from which the TypeScript and Dart clients are generated. */
export const OPENAPI_EXPORT_PATH = join(import.meta.dir, "..", "..", "..", "client", "openapi.json");

/** Indentation of the exported JSON, in spaces. */
const EXPORT_INDENT = 2;

/** Bytes of the secret of the application built for the export, which signs nothing. */
const UNUSED_SECRET_BYTES = 32;

/**
 * Settings of an application that serves no request but its OpenAPI document.
 *
 * None of them is ever read by a request, and the secret is random so that no value of a real instance is needed.
 */
function documentOnlyVars(): Vars {
  return readVars({
    DATABASE_URL: "sqlite:///spendid-openapi-export.db",
    BASE_URL: "http://localhost",
    SECRET_KEY: randomBytes(UNUSED_SECRET_BYTES).toString("hex"),
    STORAGE_DIR: join(tmpdir(), "spendid-openapi-export"),
    REGISTRATION: "closed",
  });
}

/**
 * Assembles the application as the server does, over a database that never connects.
 *
 * Every route is declared, so that the document lists it.
 *
 * @returns The application, which answers its OpenAPI document and nothing else.
 */
export function createDocumentOnlyApp(): OpenAPIHono {
  return composeServer(documentOnlyVars(), { database: openOfflineDatabase() }).app;
}

/**
 * Reads the OpenAPI document of the versioned API, as `/v1/doc` serves it, without a database.
 *
 * @returns The parsed document.
 * @throws {Error} If the application does not answer its document.
 */
export async function readOpenApiDocument(): Promise<unknown> {
  const app = createDocumentOnlyApp();
  const response = await app.request(`${API_PREFIX}${OPENAPI_DOC_PATH}`);

  if (!response.ok) {
    throw new Error(`The application answered its OpenAPI document with the status ${response.status}.`);
  }

  return await response.json();
}

/**
 * Writes the OpenAPI document as the text of the exported file.
 *
 * @param document - Parsed document.
 * @returns Indented JSON ending with a line break, so that a change reads line by line in a diff.
 */
export function serializeOpenApiDocument(document: unknown): string {
  return `${JSON.stringify(document, null, EXPORT_INDENT)}\n`;
}
