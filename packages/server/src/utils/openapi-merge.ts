import { isDeepStrictEqual } from "node:util";
import type { OpenAPIHono } from "@hono/zod-openapi";

type OpenApiDocument = ReturnType<OpenAPIHono["getOpenAPI31Document"]>;

/** Joins two maps of a document, refusing a key that both hold with different values. */
function joinEntries<V>(
  section: string,
  base: Readonly<Record<string, V>> | undefined,
  added: Readonly<Record<string, V>> | undefined,
): Record<string, V> {
  const joined: Record<string, V> = { ...base };

  for (const [key, value] of Object.entries(added ?? {})) {
    if (Object.hasOwn(joined, key) && !isDeepStrictEqual(joined[key], value)) {
      throw new Error(`The OpenAPI documents describe ${section} ${key} differently.`);
    }

    joined[key] = value;
  }

  return joined;
}

/**
 * Adds the paths and schemas of a document to another one.
 *
 * @param base - Document whose settings (version, info, tags) the result keeps.
 * @param added - Document whose paths follow those of the base.
 * @returns The joined document.
 * @throws {Error} If both documents describe a path or a schema differently.
 */
export function mergeOpenApiDocuments(base: OpenApiDocument, added: OpenApiDocument): OpenApiDocument {
  return {
    ...base,
    paths: joinEntries("the path", base.paths, added.paths),
    components: {
      ...base.components,
      schemas: joinEntries("the schema", base.components?.schemas, added.components?.schemas),
    },
  };
}
