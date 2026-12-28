/** Prefix of a reference to a schema of the components. */
export const SCHEMA_REF_PREFIX = "#/components/schemas/";

/** Object of the document, whose content is not checked. */
type JsonObject = Record<string, unknown>;

/** Part of an operation that holds schemas. */
type OperationPart = "parameters" | "requestBody" | "responses";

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

/**
 * Lists the operations of an OpenAPI document.
 *
 * @param document - OpenAPI document.
 * @returns The operations of every path, those of the document itself and not copies.
 */
export function operationsOf(document: unknown): JsonObject[] {
  const paths = isObject(document) && isObject(document["paths"]) ? Object.values(document["paths"]) : [];

  return paths.filter(isObject).flatMap((item) => Object.values(item).filter(isObject));
}

/**
 * Gives the schemas of the components of an OpenAPI document.
 *
 * @param document - OpenAPI document.
 * @returns The schemas by name, those of the document itself and not copies.
 * @throws {Error} The document has no schemas.
 */
export function schemasOf(document: unknown): JsonObject {
  if (!isObject(document) || !isObject(document["components"]) || !isObject(document["components"]["schemas"])) {
    throw new Error("The OpenAPI document has no schemas.");
  }

  return document["components"]["schemas"];
}

/**
 * Lists the components that some parts of the operations hold, directly or through other components.
 *
 * @param document - OpenAPI document.
 * @param parts - Parts to read in every operation, such as `responses`.
 * @returns The names of those components.
 * @throws {Error} The document has no schemas.
 */
export function listSchemaNames(document: unknown, parts: readonly OperationPart[]): ReadonlySet<string> {
  const schemas = schemasOf(document);
  const names = new Set<string>();

  for (const operation of operationsOf(document)) {
    for (const part of parts) {
      collectReferences(operation[part], schemas, names);
    }
  }

  return names;
}
