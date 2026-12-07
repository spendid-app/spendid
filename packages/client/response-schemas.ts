import { readFileSync } from "node:fs";

/** Prefix of a reference to a schema of the components. */
const SCHEMA_REF_PREFIX = "#/components/schemas/";

type JsonObject = Readonly<Record<string, unknown>>;

function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Collects the names of the components that a value of the document references, and theirs in turn. */
function collectReferences(value: unknown, schemas: JsonObject, names: Set<string>): void {
  if (Array.isArray(value)) {
    for (const item of value) {
      collectReferences(item, schemas, names);
    }

    return;
  }

  if (!isObject(value)) {
    return;
  }

  const reference = value["$ref"];

  if (typeof reference === "string" && reference.startsWith(SCHEMA_REF_PREFIX)) {
    const name = reference.slice(SCHEMA_REF_PREFIX.length);

    if (!names.has(name)) {
      names.add(name);
      collectReferences(schemas[name], schemas, names);
    }
  }

  for (const nested of Object.values(value)) {
    collectReferences(nested, schemas, names);
  }
}

function operationsOf(document: JsonObject): JsonObject[] {
  const paths = isObject(document["paths"]) ? Object.values(document["paths"]) : [];

  return paths.filter(isObject).flatMap((item) => Object.values(item).filter(isObject));
}

/**
 * Lists the components that a response of an OpenAPI document holds, directly or through other components.
 *
 * A component that a request body holds too, such as an export that a group import sends back, is listed.
 *
 * @param documentPath - Path of the OpenAPI document, in JSON.
 * @returns The names of those components.
 * @throws {Error} The document has no schemas.
 */
export function readResponseSchemaNames(documentPath: string): ReadonlySet<string> {
  const document: unknown = JSON.parse(readFileSync(documentPath, "utf8"));

  if (!isObject(document) || !isObject(document["components"]) || !isObject(document["components"]["schemas"])) {
    throw new Error("The OpenAPI document has no schemas.");
  }

  const schemas = document["components"]["schemas"];
  const names = new Set<string>();

  for (const operation of operationsOf(document)) {
    collectReferences(operation["responses"], schemas, names);
  }

  return names;
}
