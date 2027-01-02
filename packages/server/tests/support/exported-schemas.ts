import { readFileSync } from "node:fs";
import { OPENAPI_EXPORT_PATH } from "../../src/dev/openapi-document";

/** Prefix of a reference to a schema of the components. */
const SCHEMA_REF_PREFIX = "#/components/schemas/";

/** Keys of a schema under which other schemas are nested. */
const NESTING_KEYS = ["properties", "items", "anyOf", "oneOf", "allOf", "additionalProperties"] as const;

type JsonObject = Readonly<Record<string, unknown>>;

/** A schema that the exported document holds, and where it stands. */
export type LocatedSchema = {
  /** Schema and property, such as `Change.entity`, `[]` marking the items of an array. */
  readonly location: string;
  readonly schema: JsonObject;
};

/** Gives the bodies of an operation that a test reads, each with its `content` by media type. */
type BodiesReader = (operation: JsonObject) => readonly unknown[];

export function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function valuesOf(value: unknown): readonly unknown[] {
  return isObject(value) ? Object.values(value) : [];
}

/** Walks the exported document from some bodies, through every reference, and collects the schemas it meets. */
class SchemaWalker {
  readonly found: LocatedSchema[] = [];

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

    this.found.push({ location, schema });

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

/**
 * Lists the schemas that some bodies of the exported OpenAPI document hold, through every schema they reference.
 *
 * @param bodiesOf - Gives the bodies to read of each operation.
 * @returns Each schema once, those written in a body itself being located by the identifier of its operation.
 * @throws {Error} The exported document has no schemas.
 */
export function readExportedSchemas(bodiesOf: BodiesReader): readonly LocatedSchema[] {
  const document: unknown = JSON.parse(readFileSync(OPENAPI_EXPORT_PATH, "utf8"));

  if (!isObject(document) || !isObject(document["components"]) || !isObject(document["components"]["schemas"])) {
    throw new Error("The exported OpenAPI document has no schemas.");
  }

  const walker = new SchemaWalker(document["components"]["schemas"]);

  for (const operation of valuesOf(document["paths"]).flatMap(valuesOf).filter(isObject)) {
    const contents = bodiesOf(operation)
      .filter(isObject)
      .flatMap((body) => valuesOf(body["content"]));

    for (const media of contents.filter(isObject)) {
      walker.walk(media["schema"], String(operation["operationId"]));
    }
  }

  return walker.found;
}
