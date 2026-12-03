import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { z } from "zod";
import { API_PREFIX, OPENAPI_DOC_PATH } from "../src/utils/openapi";

const CONTRACT_PATH = join(import.meta.dir, "..", "..", "..", "docs", "dev", "plan", "openapi.yaml");

const contractSchemaParser = z.object({
  type: z.union([z.string(), z.array(z.string())]).optional(),
  enum: z.array(z.union([z.string(), z.number()])).optional(),
  pattern: z.string().optional(),
  required: z.array(z.string()).optional(),
  get properties() {
    return z.record(z.string(), contractSchemaParser).optional();
  },
  get items() {
    return contractSchemaParser.optional();
  },
  $ref: z.string().optional(),
  discriminator: z
    .object({
      propertyName: z.string(),
      mapping: z.record(z.string(), z.string()),
    })
    .optional(),
});

const openApiDocumentParser = z.object({
  components: z
    .object({
      schemas: z.record(z.string(), contractSchemaParser).optional(),
    })
    .optional(),
});

/** Subset of a JSON Schema of the API contract. */
export type ContractSchema = z.infer<typeof contractSchemaParser>;

/** Subset of an OpenAPI document: its named schemas. */
export type OpenApiDocument = z.infer<typeof openApiDocumentParser>;

/**
 * Reads the subset of an OpenAPI document that the tests compare.
 *
 * @param document - The parsed JSON or YAML of the document.
 * @returns The document, without the parts the tests ignore.
 * @throws {z.ZodError} If the named schemas are not shaped as the tests expect.
 */
export function parseOpenApiDocument(document: unknown): OpenApiDocument {
  return openApiDocumentParser.parse(document);
}

const contract = parseOpenApiDocument(Bun.YAML.parse(readFileSync(CONTRACT_PATH, "utf8")));

/**
 * Reads a named schema of the reference API contract.
 *
 * @param name - Name of the schema under `components.schemas`.
 * @returns The schema.
 * @throws {Error} If the contract has no schema of that name.
 */
export function contractSchema(name: string): ContractSchema {
  const schema = contract.components?.schemas?.[name];

  if (schema === undefined) {
    throw new Error(`The API contract has no schema named ${name}.`);
  }

  return schema;
}

/**
 * Reads the named schemas of the OpenAPI document that an application serves.
 *
 * @param app - Application to call.
 * @returns The schemas of `components.schemas`, by name.
 */
export async function servedDocumentSchemas(app: OpenAPIHono): Promise<Readonly<Record<string, ContractSchema>>> {
  const response = await app.request(`${API_PREFIX}${OPENAPI_DOC_PATH}`);

  return parseOpenApiDocument(await response.json()).components?.schemas ?? {};
}
