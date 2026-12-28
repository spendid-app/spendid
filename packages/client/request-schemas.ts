import {
  SCHEMA_REF_PREFIX,
  collectReferences,
  listResponseSchemaNames,
  operationsOf,
  schemasOf,
} from "./response-schemas";
import type { JsonObject } from "./response-schemas";

/** Suffix of the copy of a shared schema that requests use, the one the API already gives to its request schemas. */
const REQUEST_SCHEMA_SUFFIX = "Input";

/** Parts of an operation that describe what a client sends. */
const REQUEST_PARTS = ["parameters", "requestBody"] as const;

/** Reference that a request uses in place of another one, by the reference it replaces. */
type RequestReferences = ReadonlyMap<string, string>;

function listRequestSchemaNames(operations: readonly JsonObject[], schemas: JsonObject): ReadonlySet<string> {
  const names = new Set<string>();

  for (const operation of operations) {
    for (const part of REQUEST_PARTS) {
      collectReferences(operation[part], schemas, names);
    }
  }

  return names;
}

/** Copies a part of the document, where the references to shared schemas become those to their request copies. */
function withRequestReferences(value: unknown, references: RequestReferences): unknown {
  return JSON.parse(JSON.stringify(value), (_key, nested: unknown) =>
    typeof nested === "string" ? (references.get(nested) ?? nested) : nested,
  );
}

/**
 * Gives requests their own copy of every component that a response holds too, in place.
 *
 * The client reads a component openly as soon as a response holds it: the copy, which no response holds, keeps every
 * check. Responses keep the component and its name; the copy is named after it, such as `PayerInput` for `Payer`.
 *
 * @param document - OpenAPI document, modified.
 * @throws {Error} The document has no schemas, or already has one with the name of a copy.
 */
export function splitSharedSchemas(document: object): void {
  const schemas = schemasOf(document);
  const operations = operationsOf(document);
  const responseNames = listResponseSchemaNames(document);
  const requestNames = listRequestSchemaNames(operations, schemas);
  const sharedNames = [...requestNames].filter((name) => responseNames.has(name));
  const references: RequestReferences = new Map(
    sharedNames.map((name) => [`${SCHEMA_REF_PREFIX}${name}`, `${SCHEMA_REF_PREFIX}${name}${REQUEST_SCHEMA_SUFFIX}`]),
  );

  for (const name of requestNames) {
    const isShared = responseNames.has(name);
    const requestName = isShared ? `${name}${REQUEST_SCHEMA_SUFFIX}` : name;

    if (isShared && requestName in schemas) {
      throw new Error(`The OpenAPI document already has a schema named ${requestName}.`);
    }

    schemas[requestName] = withRequestReferences(schemas[name], references);
  }

  for (const operation of operations) {
    for (const part of REQUEST_PARTS) {
      if (operation[part] !== undefined) {
        operation[part] = withRequestReferences(operation[part], references);
      }
    }
  }
}
