import { readFileSync } from "node:fs";
import { join } from "node:path";

const DOCUMENT_PATH = join(import.meta.dir, "..", "..", "client", "openapi.json");

/** Subset of a JSON Schema read from the OpenAPI document. */
export type JsonSchema = {
  readonly $ref?: string;
  readonly minLength?: number;
  readonly maxLength?: number;
  readonly minimum?: number;
  readonly default?: number;
  readonly maximum?: number;
  readonly maxItems?: number;
  readonly pattern?: string;
  readonly description?: string;
  readonly enum?: readonly string[];
  readonly required?: readonly string[];
  readonly properties?: Readonly<Record<string, JsonSchema>>;
};

type OpenApiParameter = {
  readonly name?: string;
  readonly schema?: JsonSchema;
};

type OpenApiResponse = {
  readonly description: string;
};

type OpenApiOperation = {
  readonly responses?: Readonly<Record<string, OpenApiResponse>>;
  readonly parameters?: readonly OpenApiParameter[];
  readonly requestBody?: {
    readonly content: Readonly<Record<string, { readonly schema: JsonSchema }>>;
  };
};

type OpenApiDocument = {
  readonly paths: Readonly<Record<string, Readonly<Record<string, OpenApiOperation>>>>;
  readonly components: {
    readonly schemas: Readonly<Record<string, JsonSchema>>;
  };
};

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Checks the levels the helpers below navigate; deeper values are read defensively and compared by the tests. */
function isOpenApiDocument(value: unknown): value is OpenApiDocument {
  if (!isRecord(value) || !isRecord(value["components"])) {
    return false;
  }

  return isRecord(value["paths"]) && isRecord(value["components"]["schemas"]);
}

function readExportedDocument(): OpenApiDocument {
  const document: unknown = JSON.parse(readFileSync(DOCUMENT_PATH, "utf8"));

  if (!isOpenApiDocument(document)) {
    throw new Error("The OpenAPI document has no paths and component schemas.");
  }

  return document;
}

const openApi = readExportedDocument();

/**
 * Returns a component schema of the OpenAPI document.
 *
 * @param name Schema name under `components.schemas`.
 * @returns The schema.
 */
export function openApiSchema(name: string): JsonSchema {
  const schema = openApi.components.schemas[name];

  if (schema === undefined) {
    throw new Error(`The OpenAPI schema ${name} does not exist.`);
  }

  return schema;
}

/**
 * Returns a property of a component schema of the OpenAPI document.
 *
 * @param name Schema name under `components.schemas`.
 * @param property Property name.
 * @returns The property schema.
 */
export function openApiProperty(name: string, property: string): JsonSchema {
  const schema = openApiSchema(name).properties?.[property];

  if (schema === undefined) {
    throw new Error(`The OpenAPI schema ${name} has no property ${property}.`);
  }

  return schema;
}

/**
 * Returns an operation of the OpenAPI document.
 *
 * @param path Route path.
 * @param method Lowercase HTTP method.
 * @returns The operation.
 */
export function openApiOperation(path: string, method: string): OpenApiOperation {
  const operation = openApi.paths[path]?.[method];

  if (operation === undefined) {
    throw new Error(`The OpenAPI operation ${method} ${path} does not exist.`);
  }

  return operation;
}

/**
 * Returns the description of a response of an operation of the OpenAPI document.
 *
 * @param path Route path.
 * @param method Lowercase HTTP method.
 * @param status HTTP status of the response, as written in the document.
 * @returns The description of the response.
 */
export function openApiOperationResponseDescription(path: string, method: string, status: string): string {
  const response = openApiOperation(path, method).responses?.[status];

  if (response === undefined) {
    throw new Error(`The OpenAPI operation ${method} ${path} has no ${status} response.`);
  }

  return response.description;
}

/**
 * Returns the schema of a query parameter of an operation.
 *
 * @param path Route path.
 * @param method Lowercase HTTP method.
 * @param name Parameter name.
 * @returns The parameter schema.
 */
export function openApiParameter(path: string, method: string, name: string): JsonSchema {
  const parameter = openApiOperation(path, method).parameters?.find((entry) => entry.name === name);

  if (parameter?.schema === undefined) {
    throw new Error(`The OpenAPI operation ${method} ${path} has no parameter ${name}.`);
  }

  return parameter.schema;
}
