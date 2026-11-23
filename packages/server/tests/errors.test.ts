import { describe, expect, spyOn, test } from "bun:test";
import { type OpenAPIHono, createRoute, z } from "@hono/zod-openapi";
import { createApp } from "../src/app";
import { INTERNAL_ERROR_MESSAGE, NOT_FOUND_MESSAGE } from "../src/middlewares/errors";
import { type ErrorBody, errorBodySchema } from "../src/models/error";
import { ApiError } from "../src/utils/errors";
import { API_PREFIX, OPENAPI_DOC_PATH } from "../src/utils/openapi";
import { createRouter } from "../src/utils/router";
import { type ContractSchema, type OpenApiDocument, contractSchema } from "./contract";

/** Prefix of the routes mounted by these tests only. */
const TEST_PREFIX = "/test";

/** Secret carried by the unexpected error, which must never reach the client. */
const SECRET = "the database password is hunter2";

/** A valid UUIDv7 for the path parameter of the echo route. */
const VALID_ID = "01936b2e-8f6c-7c3a-9d4e-1f2a3b4c5d6e";

const echoRoute = createRoute({
  method: "post",
  path: "/echo/{id}",
  request: {
    params: z.object({ id: z.uuid() }),
    body: {
      content: {
        "application/json": {
          schema: z.object({ count: z.number().int() }),
        },
      },
    },
  },
  responses: {
    200: {
      description: "The validated body.",
      content: { "application/json": { schema: z.object({ count: z.number() }) } },
    },
  },
});

/**
 * Builds the application with extra routes that validate their input or throw.
 *
 * @returns The application under test.
 */
function createTestApp(): OpenAPIHono {
  const app = createApp();
  const router = createRouter()
    .openapi(echoRoute, function handleEcho(c) {
      return c.json(c.req.valid("json"), 200);
    })
    .get("/crash", function handleCrash(): Response {
      throw new Error(SECRET);
    })
    .get("/deleted", function handleDeleted(): Response {
      throw new ApiError("group_deleted", "The group was deleted.");
    });

  app.route(TEST_PREFIX, router);

  return app;
}

const app = createTestApp();

/**
 * Reads an error response and validates its body against the server schema of the error body.
 *
 * @param response - The response to read.
 * @returns The error body.
 */
async function readErrorBody(response: Response): Promise<ErrorBody> {
  expect(response.headers.get("content-type")).toContain("application/json");

  return errorBodySchema.parse(await response.json());
}

/**
 * Sends a raw JSON body to the echo route.
 *
 * @param id - Path parameter.
 * @param body - Raw request body.
 * @returns The response.
 */
async function postEcho(id: string, body: string): Promise<Response> {
  return await app.request(`${TEST_PREFIX}/echo/${id}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body,
  });
}

/**
 * Reads a named schema of the OpenAPI document served by the server.
 *
 * @param name - Name of the schema.
 * @returns The schema, or `undefined` if the document has none of that name.
 */
async function servedSchema(name: string): Promise<ContractSchema | undefined> {
  const response = await app.request(`${API_PREFIX}${OPENAPI_DOC_PATH}`);
  const document = (await response.json()) as OpenApiDocument;

  return document.components?.schemas?.[name];
}

describe("unknown routes", () => {
  test.each(["/unknown", `${API_PREFIX}/unknown`])("answer 404 not_found on %s", async (path) => {
    const response = await app.request(path);

    expect(response.status).toBe(404);
    expect(await readErrorBody(response)).toEqual({
      code: "not_found",
      message: NOT_FOUND_MESSAGE,
    });
  });
});

describe("validation errors", () => {
  test("let a valid request through", async () => {
    const response = await postEcho(VALID_ID, JSON.stringify({ count: 3 }));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ count: 3 });
  });

  test("answer 400 invalid_request with the path of an invalid body field", async () => {
    const response = await postEcho(VALID_ID, JSON.stringify({ count: "three" }));

    expect(response.status).toBe(400);

    const body = await readErrorBody(response);

    expect(body.code).toBe("invalid_request");
    expect(body.message).toStartWith("The request is invalid (json.count: ");
    expect(body.message).toEndWith(").");
  });

  test("answer 400 invalid_request for an invalid path parameter", async () => {
    const response = await postEcho("not-a-uuid", JSON.stringify({ count: 3 }));

    expect(response.status).toBe(400);

    const body = await readErrorBody(response);

    expect(body.code).toBe("invalid_request");
    expect(body.message).toContain("param.id: ");
  });

  test("answer 400 invalid_request for a body that is not JSON", async () => {
    const response = await postEcho(VALID_ID, "{");

    expect(response.status).toBe(400);
    expect((await readErrorBody(response)).code).toBe("invalid_request");
  });
});

describe("thrown errors", () => {
  test("answer a business error with its code and the status declared for it", async () => {
    const response = await app.request(`${TEST_PREFIX}/deleted`);

    expect(response.status).toBe(410);
    expect(await readErrorBody(response)).toEqual({
      code: "group_deleted",
      message: "The group was deleted.",
    });
  });

  test("log an unexpected error and answer 500 internal_error without its details", async () => {
    const stderr = spyOn(process.stderr, "write").mockImplementation(function ignoreOutput(): boolean {
      return true;
    });

    try {
      const response = await app.request(`${TEST_PREFIX}/crash`);
      const text = await response.text();
      const logged = String(stderr.mock.calls[0]?.[0]);

      expect(response.status).toBe(500);
      expect(text).not.toContain(SECRET);
      expect(errorBodySchema.parse(JSON.parse(text))).toEqual({
        code: "internal_error",
        message: INTERNAL_ERROR_MESSAGE,
      });
      expect(stderr).toHaveBeenCalledTimes(1);
      expect(logged).toContain(`GET ${TEST_PREFIX}/crash`);
      expect(logged).toContain(SECRET);
    } finally {
      stderr.mockRestore();
    }
  });
});

describe("error body contract", () => {
  test("the served ErrorBody schema is the one of the API contract", async () => {
    const expected = contractSchema("ErrorBody");
    const served = await servedSchema("ErrorBody");

    expect(served?.type).toBe(expected.type);
    expect(served?.required?.toSorted()).toEqual(expected.required?.toSorted());
    expect(served?.properties).toEqual(expected.properties);
  });

  test("the served ErrorCode enum is the one of the API contract", async () => {
    const expected = contractSchema("ErrorCode");
    const served = await servedSchema("ErrorCode");

    expect(served?.type).toBe(expected.type);
    expect(served?.enum?.toSorted()).toEqual(expected.enum?.toSorted());
  });
});
