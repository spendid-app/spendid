/** Prefix of a reference to a schema of the components. */
export const SCHEMA_REF_PREFIX = "#/components/schemas/";

/** Object of the document, whose content is not checked. */
export type JsonObject = Record<string, unknown>;

function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Collects the names of the components that a value of the document references, and theirs in turn.
 *
 * @param value - Any part of the document.
 * @param schemas - Schemas of the components, by name.
 * @param names - Names found so far, which receives the new ones.
 */
export function collectReferences(value: unknown, schemas: JsonObject, names: Set<string>): void {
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
 * Lists the components that a response of an OpenAPI document holds, directly or through other components.
 *
 * A component that a request holds too, such as an export that a group import sends back, is listed.
 *
 * @param document - OpenAPI document.
 * @returns The names of those components.
 * @throws {Error} The document has no schemas.
 */
export function listResponseSchemaNames(document: unknown): ReadonlySet<string> {
  const schemas = schemasOf(document);
  const names = new Set<string>();

  for (const operation of operationsOf(document)) {
    collectReferences(operation["responses"], schemas, names);
  }

  return names;
}
