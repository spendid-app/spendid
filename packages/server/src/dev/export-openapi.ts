import { writeFileSync } from "node:fs";
import { configureLogging, createLogger } from "../utils/logger";
import { DEFAULT_LOG_LEVEL, readLogFormat } from "../utils/vars";
import { OPENAPI_EXPORT_PATH, readOpenApiDocument, serializeOpenApiDocument } from "./openapi-document";

const log = createLogger("init");

/**
 * Exports the OpenAPI document of the routes to `packages/client/openapi.json`.
 *
 * Needs no database and no environment variable: the application is built over a database that never connects.
 */
async function exportOpenApiDocument(): Promise<void> {
  configureLogging(DEFAULT_LOG_LEVEL, undefined, readLogFormat());
  writeFileSync(OPENAPI_EXPORT_PATH, serializeOpenApiDocument(await readOpenApiDocument()));
  log.info("The OpenAPI document is exported.", { path: OPENAPI_EXPORT_PATH });
}

await exportOpenApiDocument();
