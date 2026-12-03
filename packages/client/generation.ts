import { fileURLToPath } from "node:url";
import type { UserConfig } from "@hey-api/openapi-ts";

/** OpenAPI document exported by the server, the only input of the generation. */
const OPENAPI_DOCUMENT_PATH = fileURLToPath(new URL("openapi.json", import.meta.url));

/** Folder of the generated client, written only by `bun run client:generate`. */
export const GENERATED_PATH = fileURLToPath(new URL("src/generated", import.meta.url));

/**
 * Settings of the generation of the client, shared by `openapi-ts.config.ts` and the test that finds a stale client.
 *
 * @param outputPath - Folder that receives the generated files.
 * @returns The settings: types, zod schemas, and functions that validate each request and response.
 */
export function generationConfig(outputPath: string): UserConfig {
  return {
    input: OPENAPI_DOCUMENT_PATH,
    output: outputPath,
    logs: { level: "silent" },
    plugins: [
      "@hey-api/client-fetch",
      "@hey-api/typescript",
      "zod",
      {
        name: "@hey-api/sdk",
        validator: true,
      },
    ],
  };
}
