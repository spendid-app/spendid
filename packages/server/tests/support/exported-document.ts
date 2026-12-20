import { readFileSync } from "node:fs";
import * as clientSchemas from "@spendid/client/schemas";
import { z } from "zod";
import { OPENAPI_EXPORT_PATH } from "../../src/dev/openapi-document";
import { API_PREFIX } from "../../src/utils/openapi";
import type { DocumentedRoute } from "./authorization-rows";

const HTTP_METHODS: ReadonlySet<string> = new Set(["get", "put", "post", "delete", "patch"]);

const exportedOperationParser = z.object({
  operationId: z.string(),
  servers: z.array(z.object({ url: z.string() })).optional(),
  parameters: z.array(z.object({ in: z.string(), name: z.string() })).default([]),
  requestBody: z.object({ content: z.record(z.string(), z.unknown()) }).optional(),
  responses: z.record(z.string(), z.object({ content: z.record(z.string(), z.unknown()).optional() })),
});

const exportedPathsParser = z.object({ paths: z.record(z.string(), z.record(z.string(), z.unknown())) });

/** A parameter of an operation: where it is sent and its name. */
type ExportedParameter = {
  readonly in: string;
  readonly name: string;
};

/** Media types that an operation answers with a status, `content` being absent for a response without a body. */
type ExportedResponse = {
  readonly content?: Readonly<Record<string, unknown>> | undefined;
};

/** An operation of `packages/client/openapi.json`, as far as the tests read it. */
export type ExportedOperation = DocumentedRoute & {
  readonly operationId: string;
  readonly parameters: readonly ExportedParameter[];
  /** Media types of its request body, none for an operation without one. */
  readonly requestMediaTypes: readonly string[];
  /** Response of each status, by the status as the document writes it (`"200"`). */
  readonly responses: Readonly<Record<string, ExportedResponse>>;
};

function exportedOperation(method: string, path: string, operation: unknown): ExportedOperation {
  const { operationId, servers, parameters, requestBody, responses } = exportedOperationParser.parse(operation);
  const server = servers?.[0]?.url;

  return {
    method,
    path,
    ...(server === undefined ? {} : { basePath: server.replace(/\/$/, "") }),
    operationId,
    parameters,
    requestMediaTypes: Object.keys(requestBody?.content ?? {}),
    responses,
  };
}

/**
 * Gives the path that serves an operation: under its own server, or under the versioned API.
 *
 * @param route - Operation, as the exported document declares it.
 * @returns The path from the root of the instance, with its `{name}` placeholders.
 */
export function servedPath(route: DocumentedRoute): string {
  return `${route.basePath ?? API_PREFIX}${route.path}`;
}

/**
 * Reads the operations of the exported OpenAPI document, the one the clients are generated from.
 *
 * @returns Every operation, in the order of the document.
 */
export function readExportedOperations(): readonly ExportedOperation[] {
  const { paths } = exportedPathsParser.parse(JSON.parse(readFileSync(OPENAPI_EXPORT_PATH, "utf8")));

  return Object.entries(paths).flatMap(([path, item]) =>
    Object.entries(item)
      .filter(([method]) => HTTP_METHODS.has(method))
      .map(([method, operation]) => exportedOperation(method, path, operation)),
  );
}

const generatedSchemas: ReadonlyMap<string, unknown> = new Map(Object.entries(clientSchemas));

/**
 * Reads a schema of an operation in the generated TypeScript client, `z<OperationId><Part>`.
 *
 * @param operationId - operationId of the operation, such as `createGroup`.
 * @param part - `Body` for its request body, `Response` for its success body.
 * @returns The zod schema the client validates that part with.
 * @throws {Error} If the generated client has no such schema.
 */
export function generatedOperationSchema(operationId: string, part: "Body" | "Response"): z.ZodType {
  const name = `z${operationId.charAt(0).toUpperCase()}${operationId.slice(1)}${part}`;
  const schema = generatedSchemas.get(name);

  if (!(schema instanceof z.ZodType)) {
    throw new Error(`The generated client has no schema named ${name}.`);
  }

  return schema;
}
