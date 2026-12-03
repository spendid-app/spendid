/**
 * Renders an OpenAPI document as the Markdown of the API reference page.
 *
 * @module
 */

import type {
  ContentObject,
  OpenApiDocument,
  OperationObject,
  ParameterObject,
  ResponseObject,
  SchemaObject,
} from "./document.ts";

/** Prefix under which the server serves the paths of the document, which does not name it. */
const API_PREFIX = "/v1";

const SCHEMA_REF_PREFIX = "#/components/schemas/";

/** Start of the anchor of a schema, apart from the anchors of the operations, which are their identifiers. */
const SCHEMA_ANCHOR_PREFIX = "schema-";

/** An operation with where it is served. */
type Endpoint = {
  readonly method: string;
  readonly path: string;
  readonly operation: OperationObject;
};

/** One row of a table of fields: a property, at any depth of the inline objects of a body. */
type Field = {
  readonly name: string;
  readonly schema: SchemaObject;
  readonly required: boolean;
};

/**
 * Escapes text of the document for a Markdown paragraph or table cell.
 *
 * `<` would open an HTML tag, `{` a Vue interpolation or a Markdown attribute, and `|` a new cell.
 */
function escapeText(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll("{", "&#123;")
    .replaceAll("|", "\\|")
    .replaceAll(/\s*\n\s*/g, " ");
}

function code(value: string): string {
  return `\`${value.replaceAll("|", "\\|")}\``;
}

/** VitePress lowercases the fragment of a link, so every anchor is written lowercase. */
function anchorOf(name: string): string {
  return name.toLowerCase();
}

function schemaAnchor(name: string): string {
  return anchorOf(`${SCHEMA_ANCHOR_PREFIX}${name}`);
}

function schemaLink(ref: string): string {
  const name = ref.slice(SCHEMA_REF_PREFIX.length);

  return `[${name}](#${schemaAnchor(name)})`;
}

function joinTypes(schemas: readonly SchemaObject[], word: string): string {
  return schemas.map(typeOf).join(` ${word} `);
}

function namedType(type: string, schema: SchemaObject): string {
  if (type === "array") {
    return `array of ${typeOf(schema.items ?? {})}`;
  }

  if (type === "object" && typeof schema.additionalProperties === "object") {
    return `map of ${typeOf(schema.additionalProperties)}`;
  }

  return schema.format === undefined ? type : `${type} (${schema.format})`;
}

/** Describes the type of a schema in a few words, with a link for a named one. */
function typeOf(schema: SchemaObject): string {
  if (schema.$ref !== undefined) {
    return schemaLink(schema.$ref);
  }

  const alternatives = schema.oneOf ?? schema.anyOf;

  if (alternatives !== undefined) {
    return joinTypes(alternatives, "or");
  }

  if (schema.allOf !== undefined) {
    return joinTypes(schema.allOf, "and");
  }

  if (schema.enum !== undefined) {
    return schema.enum.map((value) => code(JSON.stringify(value))).join(" or ");
  }

  const types = typeof schema.type === "string" ? [schema.type] : (schema.type ?? []);

  return types.length === 0 ? "any" : types.map((type) => namedType(type, schema)).join(" or ");
}

function constraintsOf(schema: SchemaObject): string {
  const bounds: ReadonlyArray<readonly [string, number | undefined]> = [
    ["min", schema.minimum],
    ["more than", schema.exclusiveMinimum],
    ["max", schema.maximum],
    ["min length", schema.minLength],
    ["max length", schema.maxLength],
    ["min items", schema.minItems],
    ["max items", schema.maxItems],
  ];
  const parts = bounds.flatMap(([label, value]) => (value === undefined ? [] : [`${label} ${value}`]));

  if (schema.pattern !== undefined) {
    parts.push(`pattern ${code(schema.pattern)}`);
  }

  if (schema.default !== undefined) {
    parts.push(`default ${code(JSON.stringify(schema.default))}`);
  }

  // The constraints of the items of an array show on the row of the array.
  const items = schema.items === undefined ? "" : constraintsOf(schema.items);

  if (items !== "") {
    parts.push(`each: ${items}`);
  }

  return parts.join(", ");
}

/** Constraints of a schema followed by what describes it, for the cell of a table. */
function detailsOf(schema: SchemaObject, description: string | undefined = schema.description): string {
  return [constraintsOf(schema), escapeText(description ?? "")].filter(Boolean).join(", ");
}

/** Inline object that a schema holds: its schema, and what goes before the names of its fields. */
type InlineObject = {
  readonly schema: SchemaObject;
  readonly prefix: string;
};

/** Finds the object a schema writes out: itself, the items of an array, or one side of a nullable value. */
function inlineObject(schema: SchemaObject, name: string): InlineObject | undefined {
  if (schema.properties !== undefined) {
    return {
      schema,
      prefix: name === "" ? "" : `${name}.`,
    };
  }

  if (schema.items !== undefined) {
    return inlineObject(schema.items, `${name}[]`);
  }

  return (schema.oneOf ?? schema.anyOf)
    ?.map((alternative) => inlineObject(alternative, name))
    .find((found) => found !== undefined);
}

function fieldsOf(schema: SchemaObject, prefix: string): Field[] {
  const required = new Set(schema.required);

  return Object.entries(schema.properties ?? {}).flatMap(([property, value]) => {
    const name = `${prefix}${property}`;
    const field: Field = {
      name,
      schema: value,
      required: required.has(property),
    };
    const nested = inlineObject(value, name);

    return nested === undefined ? [field] : [field].concat(fieldsOf(nested.schema, nested.prefix));
  });
}

function tableLine(cells: readonly string[]): string {
  return `| ${cells.join(" | ")} |`;
}

function table(headers: readonly string[], rows: ReadonlyArray<readonly string[]>): string {
  return [tableLine(headers), tableLine(headers.map(() => "---")), ...rows.map(tableLine)].join("\n");
}

function fieldTable(fields: readonly Field[]): string {
  return table(
    ["Field", "Type", "Required", "Constraints"],
    fields.map((field) => [
      code(field.name),
      typeOf(field.schema),
      field.required ? "yes" : "no",
      detailsOf(field.schema),
    ]),
  );
}

function parameterTable(parameters: readonly ParameterObject[]): string {
  return table(
    ["Parameter", "In", "Type", "Required", "Constraints"],
    parameters.map((parameter) => [
      code(parameter.name),
      parameter.in,
      typeOf(parameter.schema ?? {}),
      parameter.required === true ? "yes" : "no",
      detailsOf(parameter.schema ?? {}, parameter.description),
    ]),
  );
}

function bodyBlocks(content: ContentObject): string[] {
  return Object.entries(content).flatMap(([mediaType, { schema = {} }]) => {
    const object = inlineObject(schema, "");
    const heading = `**Request body** (${code(mediaType)}): ${typeOf(schema)}`;

    return object === undefined ? [heading] : [heading, fieldTable(fieldsOf(object.schema, object.prefix))];
  });
}

function responseBody(content: ContentObject | undefined): string {
  return Object.entries(content ?? {})
    .map(([mediaType, { schema }]) => {
      const type = schema === undefined ? "" : typeOf(schema);

      return mediaType === "application/json" ? type : [code(mediaType), type].filter(Boolean).join(" ");
    })
    .join(", ");
}

/** Fields of the inline objects of the successful answers, which no named schema describes. */
function responseFieldBlocks(responses: Readonly<Record<string, ResponseObject>>): string[] {
  return Object.entries(responses)
    .filter(([status]) => status.startsWith("2"))
    .flatMap(([status, { content = {} }]) =>
      Object.values(content).flatMap(({ schema = {} }) => {
        const object = inlineObject(schema, "");

        return object === undefined
          ? []
          : [`**Fields of the ${status} answer**`, fieldTable(fieldsOf(object.schema, object.prefix))];
      }),
    );
}

function endpointBlocks({ method, path, operation }: Endpoint): string[] {
  const blocks = [`### ${code(`${method.toUpperCase()} ${API_PREFIX}${path}`)} {#${anchorOf(operation.operationId)}}`];

  for (const text of [operation.summary, operation.description]) {
    if (text !== undefined) {
      blocks.push(escapeText(text));
    }
  }

  if (operation.parameters !== undefined) {
    blocks.push(parameterTable(operation.parameters));
  }

  if (operation.requestBody !== undefined) {
    blocks.push(...bodyBlocks(operation.requestBody.content));
  }

  blocks.push(
    table(
      ["Status", "Body", "Description"],
      Object.entries(operation.responses).map(([status, response]) => [
        status,
        responseBody(response.content),
        escapeText(response.description),
      ]),
    ),
    ...responseFieldBlocks(operation.responses),
  );

  return blocks;
}

/** Name of the section of an operation: its first tag, or the first segment of its path. */
function sectionOf({ path, operation }: Endpoint): string {
  const name = (operation.tags?.[0] ?? path.split("/")[1] ?? "").replaceAll("-", " ");

  return name.charAt(0).toUpperCase() + name.slice(1);
}

function endpointsOf(document: OpenApiDocument): Endpoint[] {
  return Object.entries(document.paths).flatMap(([path, methods]) =>
    Object.entries(methods).map(([method, operation]) => ({
      method,
      path,
      operation,
    })),
  );
}

function schemaBlocks([name, schema]: readonly [string, SchemaObject]): string[] {
  const blocks = [`### ${name} {#${schemaAnchor(name)}}`];

  if (schema.description !== undefined) {
    blocks.push(escapeText(schema.description));
  }

  if (schema.properties !== undefined) {
    return [...blocks, fieldTable(fieldsOf(schema, ""))];
  }

  // The description of a named schema is already above its type.
  return [...blocks, [typeOf(schema), constraintsOf(schema)].filter(Boolean).join(", ")];
}

/**
 * Renders the operations of a document, grouped in sections, then its named schemas.
 *
 * The heading of an operation takes its `operationId` as anchor, that of a schema `schema-<name>`, both lowercased.
 *
 * @param document - OpenAPI document of the versioned API.
 * @returns The Markdown of the page, without its title and introduction.
 */
export function renderApiReference(document: OpenApiDocument): string {
  const sections = new Map<string, Endpoint[]>();

  for (const endpoint of endpointsOf(document)) {
    const section = sectionOf(endpoint);

    sections.set(section, [...(sections.get(section) ?? []), endpoint]);
  }

  const blocks = [...sections].flatMap(([section, endpoints]) =>
    [`## ${section}`].concat(endpoints.flatMap(endpointBlocks)),
  );

  blocks.push("## Schemas", ...Object.entries(document.components.schemas).flatMap(schemaBlocks));

  return `${blocks.join("\n\n")}\n`;
}
