import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { z } from "@hono/zod-openapi";
import { ERROR_CODES } from "@spendid/shared";
import { OPENAPI_EXPORT_PATH, readOpenApiDocument, serializeOpenApiDocument } from "../src/dev/openapi-document";
import { ERROR_CODE_SCHEMA_NAME } from "../src/models/error";
import { API_PREFIX, API_TAGS, OPENAPI_DOC_PATH } from "../src/utils/openapi";
import { createAccountsApp } from "./accounts";
import { openEmptyDatabase } from "./db/databases";
import type { TestDatabase } from "./db/databases";
import { readExportedOperations } from "./exported-document";

const exportedSchemaParser = z.object({
  description: z.string().optional(),
  enum: z.array(z.string()).optional(),
  properties: z.record(z.string(), z.unknown()).optional(),
});

const exportedOperationParser = z.object({
  operationId: z.string().optional(),
  summary: z.string().optional(),
  tags: z.array(z.string()).optional(),
});

const exportedDocumentParser = z.object({
  paths: z.record(z.string(), z.record(z.string(), exportedOperationParser)),
  tags: z
    .array(
      z.object({
        name: z.string(),
        description: z.string().optional(),
      }),
    )
    .optional(),
  components: z.object({ schemas: z.record(z.string(), exportedSchemaParser) }),
});

type ExportedSchema = z.infer<typeof exportedSchemaParser>;

type ExportedOperation = z.infer<typeof exportedOperationParser>;

const exportedText = readFileSync(OPENAPI_EXPORT_PATH, "utf8");
const exported = exportedDocumentParser.parse(JSON.parse(exportedText));

function exportedSchema(name: string): ExportedSchema {
  const schema = exported.components.schemas[name];

  if (schema === undefined) {
    throw new Error(`The exported document has no schema named ${name}.`);
  }

  return schema;
}

/** Media types that a request body may have: JSON, or a multipart form for the upload of a file. */
const REQUEST_MEDIA_TYPES: readonly string[] = ["application/json", "multipart/form-data"];

const JSON_MEDIA_TYPE = "application/json";

const ERROR_BODY_REF = "#/components/schemas/ErrorBody";

const operationsWithBody = readExportedOperations().filter((operation) => operation.requestMediaTypes.length > 0);

/** Longest summary of an operation: a short title, the longer text going into its description. */
const MAX_SUMMARY_LENGTH = 40;

const TAG_NAMES: readonly string[] = Object.values(API_TAGS).map((tag) => tag.name);

function exportedOperations(): readonly ExportedOperation[] {
  return Object.values(exported.paths).flatMap((operations) => Object.values(operations));
}

function operationIds(): readonly (string | undefined)[] {
  return exportedOperations().map((operation) => operation.operationId);
}

describe("export of the OpenAPI document", () => {
  let database: TestDatabase;

  beforeAll(async () => {
    database = await openEmptyDatabase("sqlite");
  });

  afterAll(async () => {
    await database.destroy();
  });

  test("the document read without a database is the one a running server serves", async () => {
    const served: unknown = await (
      await createAccountsApp(database).request(`${API_PREFIX}${OPENAPI_DOC_PATH}`)
    ).json();

    expect(await readOpenApiDocument()).toEqual(served);
  });

  test("packages/client/openapi.json is the export of the current routes (run `bun run client:generate`)", async () => {
    expect(exportedText).toBe(serializeOpenApiDocument(await readOpenApiDocument()));
  });
});

describe("exported OpenAPI document", () => {
  test.each(Object.entries(ERROR_CODES))("ErrorCode lists %s with each of its statuses", (code, contract) => {
    const errorCode = exportedSchema(ERROR_CODE_SCHEMA_NAME);

    expect(errorCode.enum).toContain(code);

    for (const status of [contract.httpStatus, contract.mutationStatus]) {
      if (status !== null) {
        expect(errorCode.description).toContain(`${code} (${status})`);
      }
    }
  });

  test("ErrorCode lists no code outside ERROR_CODES", () => {
    expect(exportedSchema(ERROR_CODE_SCHEMA_NAME).enum?.toSorted()).toEqual(Object.keys(ERROR_CODES).toSorted());
  });

  test("MutationResult carries the detail of an invalid mutation", () => {
    expect(Object.keys(exportedSchema("MutationResult").properties ?? {})).toContain("detail");
  });

  test("every operation has an operationId of its own, which names its function in the generated clients", () => {
    const ids = operationIds();

    expect(ids).not.toContain(undefined);
    expect(new Set(ids).size).toBe(ids.length);
  });

  test.each(exportedOperations().map((operation) => [operation.operationId, operation] as const))(
    "%s has exactly one tag of API_TAGS and a short summary",
    (_operationId, operation) => {
      const summary = operation.summary ?? "";

      expect(operation.tags).toHaveLength(1);
      expect(TAG_NAMES).toContain(operation.tags?.[0] ?? "");
      expect(summary).not.toBe("");
      expect(summary.length).toBeLessThanOrEqual(MAX_SUMMARY_LENGTH);
      expect(summary).not.toMatch(/\.$/);
    },
  );

  test("the document declares every tag of API_TAGS, with its description, and each one has an operation", () => {
    const usedTags = new Set(exportedOperations().flatMap((operation) => operation.tags ?? []));

    expect(exported.tags).toEqual(Object.values(API_TAGS));
    expect([...usedTags].toSorted()).toEqual([...TAG_NAMES].toSorted());
  });

  test.each(operationsWithBody.map((operation) => [operation.operationId, operation] as const))(
    "%s takes a JSON or multipart body and declares 413 payload_too_large, since every body has a limit",
    (_operationId, operation) => {
      expect(REQUEST_MEDIA_TYPES).toEqual(expect.arrayContaining([...operation.requestMediaTypes]));
      expect(operation.responses["413"]?.content).toEqual({ [JSON_MEDIA_TYPE]: { schema: { $ref: ERROR_BODY_REF } } });
    },
  );
});
