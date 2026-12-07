import { readFileSync } from "node:fs";
import { OPENAPI_EXPORT_PATH } from "../src/dev/openapi-document";

/** Prefix of a reference to a schema of the components. */
const SCHEMA_REF_PREFIX = "#/components/schemas/";

/** Keys of a schema under which other schemas are nested. */
const NESTING_KEYS = ["properties", "items", "anyOf", "oneOf", "allOf", "additionalProperties"] as const;

/** An enum that a response of the exported document holds, where it stands and its values. */
export type ResponseEnum = {
  /** Schema and property of the enum, such as `Change.entity`, `[]` marking the items of an array. */
  readonly location: string;
  readonly values: readonly string[];
};

type JsonObject = Readonly<Record<string, unknown>>;

function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Walks the exported document from its responses, through every reference, and collects the enums it meets. */
class ResponseEnumWalker {
  readonly enums = new Map<string, readonly string[]>();

  private readonly visited = new Set<string>();

  constructor(private readonly schemas: JsonObject) {}

  walk(schema: unknown, location: string): void {
    if (!isObject(schema)) {
      return;
    }

    if (typeof schema["$ref"] === "string") {
      this.walkReference(schema["$ref"]);

      return;
    }

    if (Array.isArray(schema["enum"])) {
      this.enums.set(location, schema["enum"].map(String));
    }

    for (const key of NESTING_KEYS) {
      this.walkNested(schema[key], key, location);
    }
  }

  private walkReference(reference: string): void {
    const name = reference.slice(SCHEMA_REF_PREFIX.length);

    if (!this.visited.has(name)) {
      this.visited.add(name);
      this.walk(this.schemas[name], name);
    }
  }

  private walkNested(nested: unknown, key: (typeof NESTING_KEYS)[number], location: string): void {
    if (key === "properties" && isObject(nested)) {
      for (const [property, schema] of Object.entries(nested)) {
        this.walk(schema, `${location}.${property}`);
      }
    } else if (Array.isArray(nested)) {
      for (const schema of nested) {
        this.walk(schema, location);
      }
    } else {
      this.walk(nested, key === "items" ? `${location}[]` : location);
    }
  }
}

function responseSchemas(document: JsonObject): Array<[string, unknown]> {
  const paths = isObject(document["paths"]) ? Object.values(document["paths"]) : [];

  return paths.filter(isObject).flatMap((item) =>
    Object.values(item)
      .filter(isObject)
      .flatMap((operation) => {
        const responses = isObject(operation["responses"]) ? Object.values(operation["responses"]) : [];
        const operationId = String(operation["operationId"]);

        return responses
          .filter(isObject)
          .flatMap((response) => (isObject(response["content"]) ? Object.values(response["content"]) : []))
          .filter(isObject)
          .map((media): [string, unknown] => [operationId, media["schema"]]);
      }),
  );
}

/**
 * Lists the enums that the responses of the exported OpenAPI document hold, through every schema they reference.
 *
 * @returns Each enum with its location, sorted by location.
 */
export function readResponseEnums(): ResponseEnum[] {
  const document: unknown = JSON.parse(readFileSync(OPENAPI_EXPORT_PATH, "utf8"));

  if (!isObject(document) || !isObject(document["components"]) || !isObject(document["components"]["schemas"])) {
    throw new Error("The exported OpenAPI document has no schemas.");
  }

  const walker = new ResponseEnumWalker(document["components"]["schemas"]);

  for (const [operationId, schema] of responseSchemas(document)) {
    walker.walk(schema, operationId);
  }

  return [...walker.enums.entries()]
    .map(([location, values]) => ({
      location,
      values,
    }))
    .toSorted((first, second) => first.location.localeCompare(second.location));
}
