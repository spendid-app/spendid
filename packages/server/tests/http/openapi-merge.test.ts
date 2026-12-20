import { describe, expect, test } from "bun:test";
import { mergeOpenApiDocuments } from "../../src/utils/openapi-merge";

const info = { title: "Test", version: "1.0.0" };

const stringSchema = { type: "string" as const };

describe("mergeOpenApiDocuments", () => {
  test("adds the paths and schemas of a document after those of the base, keeping the settings of the base", () => {
    const merged = mergeOpenApiDocuments(
      { openapi: "3.1.0", info, tags: [{ name: "Base" }], paths: { "/a": {} }, components: { schemas: { A: {} } } },
      { openapi: "3.1.0", info, paths: { "/b": {} }, components: { schemas: { A: {}, B: stringSchema } } },
    );

    expect(merged).toEqual({
      openapi: "3.1.0",
      info,
      tags: [{ name: "Base" }],
      paths: { "/a": {}, "/b": {} },
      components: { schemas: { A: {}, B: stringSchema } },
    });
  });

  test("refuses a schema that the two documents describe differently", () => {
    expect(() =>
      mergeOpenApiDocuments(
        { openapi: "3.1.0", info, components: { schemas: { A: {} } } },
        { openapi: "3.1.0", info, components: { schemas: { A: stringSchema } } },
      ),
    ).toThrow("The OpenAPI documents describe the schema A differently.");
  });

  test("refuses a path that the two documents describe differently", () => {
    expect(() =>
      mergeOpenApiDocuments(
        { openapi: "3.1.0", info, paths: { "/a": {} } },
        { openapi: "3.1.0", info, paths: { "/a": { summary: "Another" } } },
      ),
    ).toThrow("The OpenAPI documents describe the path /a differently.");
  });
});
