import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { $ } from "@hey-api/openapi-ts";
import type { UserConfig } from "@hey-api/openapi-ts";
import { splitSharedSchemas } from "./request-schemas";
import { listResponseSchemaNames } from "./response-schemas";

/** OpenAPI document exported by the server, the only input of the generation. */
const OPENAPI_DOCUMENT_PATH = fileURLToPath(new URL("openapi.json", import.meta.url));

/** Folder of the generated client, written only by `bun run client:generate`. */
export const GENERATED_PATH = fileURLToPath(new URL("src/generated", import.meta.url));

/** Index of the part of an operation in the path of one of its schemas: `paths`, the path, the method, the part. */
const OPERATION_PART_INDEX = 3;

/** Where a schema stands in the document, as the resolvers of hey-api receive it. */
type SchemaPath = {
  readonly "~ref": ReadonlyArray<string | number>;
};

/** Context that every resolver of hey-api receives, as far as this configuration reads it. */
type SchemaContext = {
  readonly path: SchemaPath;
};

/** One value of an enum, as hey-api reads it. */
type EnumItem = {
  readonly type?: unknown;
};

/** Context of the resolver of an enum, as far as this configuration reads it. */
type EnumContext = SchemaContext & {
  readonly schema: {
    readonly items?: readonly EnumItem[] | undefined;
  };
};

/** Type of the values of an enum that a later server may extend. */
type OpenEnumBase = "string" | "number";

type PluginConfig = NonNullable<UserConfig["plugins"]>[number];

const responseSchemaNames = listResponseSchemaNames(JSON.parse(readFileSync(OPENAPI_DOCUMENT_PATH, "utf8")));

/**
 * Tells whether a schema is read from a response, where a later server may send what this client does not know.
 *
 * @param context - Context of a resolver, with the path of its schema.
 * @returns Whether the schema is a component that a response holds, or a part of the responses of an operation.
 */
function isReadFromResponse({ path }: SchemaContext): boolean {
  const [root, section, name] = path["~ref"];

  if (root === "components") {
    return section === "schemas" && typeof name === "string" && responseSchemaNames.has(name);
  }

  return root === "paths" && path["~ref"][OPERATION_PART_INDEX] === "responses";
}

/**
 * Finds the type that the values of an enum share, which an unknown value of it keeps.
 *
 * @param context - Context of the resolver of the enum.
 * @returns `string` or `number`, or undefined for an enum that mixes types, which stays closed.
 */
function openEnumBase({ schema }: EnumContext): OpenEnumBase | undefined {
  const types = new Set((schema.items ?? []).map((item) => (item.type === "integer" ? "number" : item.type)));
  const [type] = types;

  return types.size === 1 && (type === "string" || type === "number") ? type : undefined;
}

/**
 * Builds the plugin of the types, where an enum of a response also admits any other value of its type.
 *
 * A value added by a later server then still type-checks, as `'a' | 'b' | (string & {})`.
 *
 * hey-api builds the properties of an object without their path: the enums met while it builds a response object are
 * those of a response.
 */
function typesPlugin(): PluginConfig {
  let responseObjectDepth = 0;

  return {
    name: "@hey-api/typescript",
    $resolvers: {
      object(context) {
        if (!isReadFromResponse(context)) {
          return undefined;
        }

        responseObjectDepth += 1;

        try {
          return context.nodes.base(context);
        } finally {
          responseObjectDepth -= 1;
        }
      },
      enum(context) {
        const base = openEnumBase(context);

        if (base === undefined || (responseObjectDepth === 0 && !isReadFromResponse(context))) {
          return undefined;
        }

        // oxlint-disable-next-line typescript/no-unsafe-class-instance-assignment -- hey-api builds its nodes with factories
        return $.type.or(context.nodes.base(context), $.type.and($.type(base), $.type.object()));
      },
    },
  };
}

/**
 * Builds the plugin of the zod schemas, which read a response as openly as the types say.
 *
 * The enums of a response admit any value of their type, and its lengths, ranges and numbers of items are left
 * unchecked, so that a later server never makes this client fail to read it. Requests keep every check, through their
 * own copy of the schemas that a response holds too.
 */
function zodPlugin(): PluginConfig {
  return {
    name: "zod",
    $resolvers: {
      enum(context) {
        const base = openEnumBase(context);

        if (base === undefined || !isReadFromResponse(context)) {
          return undefined;
        }

        const { z } = context.plugin.imports;

        // oxlint-disable-next-line typescript/no-unsafe-class-instance-assignment -- hey-api builds its nodes with factories
        return context.nodes.base(context).attr("or").call($(z).attr(base).call());
      },
      string(context) {
        if (!isReadFromResponse(context)) {
          return undefined;
        }

        const constant = context.nodes.const(context);

        if (constant !== undefined) {
          return constant;
        }

        context.chain.current = context.nodes.base(context);
        context.chain.current = context.nodes.format(context) ?? context.chain.current;

        return context.nodes.pattern(context) ?? context.chain.current;
      },
      number(context) {
        return isReadFromResponse(context) ? (context.nodes.const(context) ?? context.nodes.base(context)) : undefined;
      },
      array(context) {
        return isReadFromResponse(context) ? context.nodes.base(context) : undefined;
      },
    },
  };
}

/**
 * Settings of the generation of the client, shared by `openapi-ts.config.ts` and the test that finds a stale client.
 *
 * @param outputPath - Folder that receives the generated files.
 * @returns The settings: types, zod schemas, and functions that validate each request and response.
 */
export function generationConfig(outputPath: string): UserConfig {
  return {
    input: OPENAPI_DOCUMENT_PATH,
    output: outputPath,
    logs: { level: "silent" },
    parser: { patch: { input: splitSharedSchemas } },
    plugins: [
      "@hey-api/client-ofetch",
      typesPlugin(),
      zodPlugin(),
      { name: "@hey-api/sdk", validator: true },
      "@pinia/colada",
    ],
  };
}
