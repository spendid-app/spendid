import { readFileSync } from "node:fs";
import { join } from "node:path";

const PLAN_DIR = join(import.meta.dir, "..", "..", "..", "docs", "dev", "plan");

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
    readonly responses: Readonly<Record<string, OpenApiResponse>>;
    readonly parameters?: Readonly<Record<string, OpenApiParameter>>;
  };
};

/** Integer constraints of a column CHECK in the SQL schema. */
export type ColumnCheck = {
  /** Lower bound of `char_length(...) BETWEEN min AND max`, if any. */
  readonly minLength: number | null;
  /** Upper bound of `BETWEEN min AND max` or `<= max`, if any. */
  readonly max: number | null;
  /** Exclusive lower bound of `> min`, if any. */
  readonly greaterThan: number | null;
  /** Values of `IN (...)`, or those that a comment lists after `checked by the server:`, if any. */
  readonly values: readonly string[] | null;
};

function readPlanFile(name: string): string {
  return readFileSync(join(PLAN_DIR, name), "utf8");
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Checks the levels the helpers below navigate; deeper values are read defensively and compared by the tests. */
function isOpenApiDocument(value: unknown): value is OpenApiDocument {
  if (!isRecord(value) || !isRecord(value["components"])) {
    return false;
  }

  return (
    isRecord(value["paths"]) && isRecord(value["components"]["schemas"]) && isRecord(value["components"]["responses"])
  );
}

function readOpenApiDocument(): OpenApiDocument {
  const document: unknown = Bun.YAML.parse(readPlanFile("openapi.yaml"));

  if (!isOpenApiDocument(document)) {
    throw new Error("The OpenAPI document has no paths, component schemas and component responses.");
  }

  return document;
}

const openApi = readOpenApiDocument();

const schemaSql = readPlanFile("schema.sql");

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

/**
 * Returns the schema of a reusable parameter of the OpenAPI document.
 *
 * @param name Parameter name under `components.parameters`.
 * @returns The schema of the parameter.
 */
export function openApiParameterComponent(name: string): JsonSchema {
  const schema = openApi.components.parameters?.[name]?.schema;

  if (schema === undefined) {
    throw new Error(`The OpenAPI parameter ${name} does not exist.`);
  }

  return schema;
}

/**
 * Returns the description of a reusable response of the OpenAPI document.
 *
 * @param name Response name under `components.responses`.
 * @returns The description.
 */
export function openApiResponseDescription(name: string): string {
  const response = openApi.components.responses[name];

  if (response === undefined) {
    throw new Error(`The OpenAPI response ${name} does not exist.`);
  }

  return response.description;
}

function listedValues(checked: string | undefined, serverChecked: string | undefined): string[] | null {
  if (checked !== undefined) {
    return checked.split(",").map((value) => value.trim().slice(1, -1));
  }

  return serverChecked === undefined ? null : serverChecked.split(",").map((value) => value.trim());
}

/**
 * Returns the CHECK constraints of a column of the SQL schema, and the values the server alone checks.
 *
 * @param table Table name.
 * @param column Column name.
 * @returns The bounds and values found in the column definition.
 */
export function columnCheck(table: string, column: string): ColumnCheck {
  const body = new RegExp(String.raw`CREATE TABLE ${table} \(([\s\S]*?)\n\);`).exec(schemaSql)?.[1];

  if (body === undefined) {
    throw new Error(`The SQL table ${table} does not exist.`);
  }

  const definition = new RegExp(String.raw`^\s*${column}\s.*$`, "m").exec(body)?.[0];

  if (definition === undefined) {
    throw new Error(`The SQL table ${table} has no column ${column}.`);
  }

  const between = /BETWEEN (\d+) AND (\d+)/.exec(definition);
  const atMost = /<= (\d+)/.exec(definition);
  const greaterThan = / > (\d+)/.exec(definition)?.[1];
  const max = between?.[2] ?? atMost?.[1];
  const values = /IN \(([^)]*)\)/.exec(definition)?.[1];
  const serverValues = /-- checked by the server: (.*)$/.exec(definition)?.[1];

  return {
    minLength: between?.[1] === undefined ? null : Number(between[1]),
    max: max === undefined ? null : Number(max),
    greaterThan: greaterThan === undefined ? null : Number(greaterThan),
    values: listedValues(values, serverValues),
  };
}

type EnvironmentValueKind = "defaults" | "maximums";

/**
 * Returns the default or maximum values given in a row of the environment variable table of `operations.md`.
 *
 * @param variable Name of a variable listed in the row.
 * @param kind Which values to read.
 * @returns The values in their order, from "defaults: 100 and 10,000" or "maximums: 1,000 and 1,000,000".
 * @throws {Error} If the row of the variable lists no values of this kind.
 */
export function environmentValues(variable: string, kind: EnvironmentValueKind): number[] {
  const row = readPlanFile("operations.md")
    .split("\n")
    .find((line) => line.includes(`\`${variable}\``));
  const values = row === undefined ? undefined : new RegExp(String.raw`${kind}: ([\d,]+ and [\d,]+)`).exec(row)?.[1];

  if (values === undefined) {
    throw new Error(`The variable ${variable} has no ${kind} in operations.md.`);
  }

  return values.split(" and ").map((value) => Number(value.replaceAll(",", "")));
}

/** The "Profile photo" rule of `functional.md`, as read from its table row. */
export type ProfilePhotoRule = {
  /** Largest size in MiB, from "at most 5 MiB". */
  readonly maxMiB: number;
  /** Accepted formats in the order of the row, from "jpeg, png or webp". */
  readonly formats: readonly string[];
};

/**
 * Returns the profile photo rule written in the business rules table of `functional.md`.
 *
 * @returns The size limit and the accepted formats.
 */
export function profilePhotoRule(): ProfilePhotoRule {
  const row = readPlanFile("functional.md")
    .split("\n")
    .find((line) => line.startsWith("| Profile photo"));
  const maxMiB = row === undefined ? undefined : /at most (\d+) MiB/.exec(row)?.[1];
  const formats = row === undefined ? undefined : /Optional, ([a-z, ]+?), at most/.exec(row)?.[1];

  if (maxMiB === undefined || formats === undefined) {
    throw new Error("The Profile photo rule of functional.md has no size limit or no formats.");
  }

  return {
    maxMiB: Number(maxMiB),
    formats: formats.split(/, | or /),
  };
}

/**
 * Returns the minimum password length written in the authentication section of `security.md`.
 *
 * @returns The minimum number of characters of a password.
 */
export function passwordMinLength(): number {
  const length = /Passwords hashed by better-auth \(scrypt\), minimum length (\d+)/.exec(
    readPlanFile("security.md"),
  )?.[1];

  if (length === undefined) {
    throw new Error("The authentication section of security.md gives no minimum password length.");
  }

  return Number(length);
}
