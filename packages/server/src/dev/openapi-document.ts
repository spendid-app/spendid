import { randomBytes } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../app";
import type { AccountsConfig } from "../app";
import { API_PREFIX, OPENAPI_DOC_PATH } from "../utils/openapi";
import { openOfflineDatabase } from "./offline-database";

/** File that the OpenAPI document is exported to, from which the TypeScript and Dart clients are generated. */
export const OPENAPI_EXPORT_PATH = join(import.meta.dir, "..", "..", "..", "client", "openapi.json");

/** Indentation of the exported JSON, in spaces. */
const EXPORT_INDENT = 2;

/** Bytes of the secret of the application built for the export, which signs nothing. */
const UNUSED_SECRET_BYTES = 32;

/**
 * Accounts of an application that serves no request but its OpenAPI document.
 *
 * Every route of an account is declared, so that the document lists it; none of these settings is ever read by a
 * request, and the secret is random so that no value of a real instance is needed.
 */
export function documentOnlyAccounts(): AccountsConfig {
  return {
    database: openOfflineDatabase(),
    storageDir: join(tmpdir(), "spendid-openapi-export"),
    baseUrl: "http://localhost",
    secret: randomBytes(UNUSED_SECRET_BYTES).toString("hex"),
    allowedOrigins: [],
    registration: { mode: "closed" },
    trustProxy: false,
  };
}

/**
 * Reads the OpenAPI document of the versioned API, as `/v1/doc` serves it, without a database.
 *
 * @returns The parsed document.
 * @throws {Error} If the application does not answer its document.
 */
export async function readOpenApiDocument(): Promise<unknown> {
  const app = createApp({ accounts: documentOnlyAccounts() });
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
