import { describe, expect, test } from "bun:test";
import openApi from "../../client/openapi.json" with { type: "json" };
import { isOpenApiDocument, type OpenApiDocument } from "../.vitepress/openapi/document";
import { insertApiReference } from "../.vitepress/openapi/markdown";
import { renderApiReference } from "../.vitepress/openapi/reference";

const DOCUMENT: OpenApiDocument = {
  openapi: "3.1.0",
  paths: {
    "/groups/{groupId}/changes": {
      get: {
        operationId: "readChanges",
        summary: "Catch up with since=<seq> | {more}",
        parameters: [
          {
            name: "limit",
            in: "query",
            schema: {
              type: "integer",
              minimum: 1,
              maximum: 500,
              default: 500,
            },
          },
        ],
        responses: {
          "200": {
            description: "A page.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    results: {
                      type: "array",
                      items: { $ref: "#/components/schemas/Change" },
                    },
                  },
                  required: ["results"],
                },
              },
            },
          },
        },
      },
    },
    "/events": {
      get: {
        operationId: "openEvents",
        responses: {
          "200": {
            description: "Stream.",
            content: { "text/event-stream": { schema: { type: "string" } } },
          },
        },
      },
    },
  },
  components: {
    schemas: {
      Change: {
        type: "object",
        properties: {
          note: {
            type: ["string", "null"],
            maxLength: 8,
          },
          kind: {
            type: "string",
            enum: ["a", "b"],
          },
        },
        required: ["kind"],
      },
    },
  },
};

describe("renderApiReference", () => {
  const page = renderApiReference(DOCUMENT);

  test("heads each operation with its method and versioned path, anchored by its identifier, in sections", () => {
    expect(page).toContain("## Groups\n\n### `GET /v1/groups/{groupId}/changes` {#readchanges}");
    expect(page).toContain("## Events\n\n### `GET /v1/events` {#openevents}");
  });

  test("escapes what Markdown or Vue would read in a text of the document", () => {
    expect(page).toContain("Catch up with since=&lt;seq> \\| &#123;more}");
  });

  test("lists parameters, answers and the fields of an inline answer, with links to named schemas", () => {
    expect(page).toContain("| `limit` | query | integer | no | min 1, max 500, default `500` |");
    expect(page).toContain("| 200 | object | A page. |");
    expect(page).toContain("| `results` | array of [Change](#schema-change) | yes |  |");
    expect(page).toContain("| 200 | `text/event-stream` string | Stream. |");
  });

  test("describes each named schema with its fields", () => {
    expect(page).toContain("## Schemas\n\n### Change {#schema-change}");
    expect(page).toContain("| `note` | string or null | no | max length 8 |");
    expect(page).toContain('| `kind` | `"a"` or `"b"` | yes |  |');
  });

  test("renders every operation and schema of the exported document of the server", () => {
    const exported: unknown = openApi;

    expect(isOpenApiDocument(exported)).toBe(true);

    if (!isOpenApiDocument(exported)) {
      return;
    }

    const reference = renderApiReference(exported);
    const operations = Object.values(exported.paths).flatMap((methods) => Object.values(methods));

    for (const { operationId } of operations) {
      expect(reference).toContain(`{#${operationId.toLowerCase()}}`);
    }

    for (const name of Object.keys(exported.components.schemas)) {
      expect(reference).toContain(`{#schema-${name.toLowerCase()}}`);
    }
  });
});

describe("insertApiReference", () => {
  test("puts the reference of the exported document in place of the placeholder", () => {
    const page = insertApiReference("# API\n\n<!-- openapi-reference -->\n");

    expect(page.startsWith("# API\n\n## Users")).toBe(true);
    expect(page).toContain("{#applymutations}");
  });

  test("leaves a page without the placeholder alone, even one that names it in a sentence", () => {
    const source = "Write <!-- openapi-reference --> on its own line.\n";

    expect(insertApiReference(source)).toBe(source);
  });
});
