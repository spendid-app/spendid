import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { type OpenAPIHono, createRoute, z } from "@hono/zod-openapi";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { bodyLimit } from "hono/body-limit";
import { HTTPException } from "hono/http-exception";
import { createApp } from "../src/app";
import { INTERNAL_ERROR_MESSAGE, NOT_FOUND_MESSAGE } from "../src/middlewares/errors";
import { type ErrorBody, errorBodySchema } from "../src/models/error";
import { ApiError } from "../src/utils/errors";
import { API_PREFIX, OPENAPI_DOC_PATH } from "../src/utils/openapi";
import { createRouter } from "../src/utils/router";
import { type ContractSchema, contractSchema, parseOpenApiDocument } from "./contract";
import { type CapturedLogs, captureLogs, stopCapturingLogs } from "./logs";

const TEST_PREFIX = "/test";

const SECRET = "the database password is hunter2";

/** Values of masked fields carried by a thrown error, which must not reach the logs. */
const MASKED_SECRETS = {
  password: "correct-horse-battery-staple",
  token: "session-token-5f2b",
  iban: "FR7630006000011234567890189",
  cookie: "better-auth.session_token=abc123",
} as const;

const VALID_ID = "01936b2e-8f6c-7c3a-9d4e-1f2a3b4c5d6e";

/** Token in the path of a request, as an invitation link carries one. */
const PATH_TOKEN = "0f8a1c2e9b7d4a6c8e1f3a5b7c9d1e2f";

const BODY_LIMIT_BYTES = 8;

const UNKNOWN_EXCEPTION_STATUS = 418;

const RETRY_AFTER_SECONDS = "30";

function throwHttpException(
  status: ContentfulStatusCode,
  message: string,
  headers: Readonly<Record<string, string>> = {},
): never {
  throw new HTTPException(status, {
    message,
    res: new Response(message, {
      status,
      headers,
    }),
  });
}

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

const notesRoute = createRoute({
  method: "post",
  path: "/notes",
  request: {
    body: {
      required: true,
      content: {
        "application/json": {
          schema: z.object({
            title: z.string(),
            tags: z.record(z.string(), z.array(z.string())),
          }),
        },
      },
    },
  },
  responses: {
    204: { description: "The note is valid." },
  },
});

function createTestApp(): OpenAPIHono {
  const app = createApp();
  const router = createRouter();

  router
    .openapi(echoRoute, function handleEcho(c) {
      return c.json(c.req.valid("json"), 200);
    })
    .openapi(notesRoute, function handleNotes(c) {
      return c.body(null, 204);
    })
    .get("/crash", function handleCrash(): Response {
      throw new Error(SECRET);
    })
    .get("/crash/:token", function handleCrashWithToken(): Response {
      throw new Error(SECRET);
    })
    .get("/crash-with-secrets", function handleCrashWithSecrets(): Response {
      throw Object.assign(new Error("The payment method could not be decrypted."), {
        password: MASKED_SECRETS.password,
        request: { headers: { cookie: MASKED_SECRETS.cookie } },
        cause: Object.assign(new Error("The session is invalid."), {
          token: MASKED_SECRETS.token,
          paymentMethod: { iban: MASKED_SECRETS.iban },
        }),
      });
    })
    .get("/deleted", function handleDeleted(): Response {
      throw new ApiError("group_deleted", "The group was deleted.");
    })
    .get("/limit-reached", function handleLimitReached(): Response {
      throw new ApiError("limit_reached", "The expense already has the maximum number of photos.");
    })
    .get("/name-taken", function handleNameTaken(): Response {
      throw new ApiError("name_taken", "The name is already used in the group.");
    })
    .post("/limited", bodyLimit({ maxSize: BODY_LIMIT_BYTES }), function handleLimited(c): Response {
      return c.body(null, 204);
    })
    .get("/unauthenticated", function rejectUnauthenticated(): never {
      throwHttpException(401, "Missing bearer token", { "www-authenticate": "Bearer" });
    })
    .get("/rate-limited", function rejectRateLimited(): never {
      throwHttpException(429, "", { "retry-after": RETRY_AFTER_SECONDS });
    })
    .get("/teapot", function rejectWithUnknownStatus(): never {
      throwHttpException(UNKNOWN_EXCEPTION_STATUS, SECRET);
    });

  app.route(TEST_PREFIX, router);

  return app;
}

const app = createTestApp();

/** Also checks the content type and validates the body against the server schema of the error body. */
async function readErrorBody(response: Response): Promise<ErrorBody> {
  expect(response.headers.get("content-type")).toContain("application/json");

  return errorBodySchema.parse(await response.json());
}

async function postEcho(id: string, body: string): Promise<Response> {
  return await app.request(`${TEST_PREFIX}/echo/${id}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body,
  });
}

async function servedSchema(name: string): Promise<ContractSchema | undefined> {
  const response = await app.request(`${API_PREFIX}${OPENAPI_DOC_PATH}`);
  const document = parseOpenApiDocument(await response.json());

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

describe("bodies that are not JSON", () => {
  let logs: CapturedLogs;

  beforeEach(() => {
    logs = captureLogs("info");
  });

  afterEach(stopCapturingLogs);

  test.each(["text/plain", "application/x-www-form-urlencoded", undefined])(
    "answer 400 invalid_request to a body of type %p on a JSON route, without logging it",
    async (contentType) => {
      const response = await app.request(`${TEST_PREFIX}/echo/${VALID_ID}`, {
        method: "POST",
        headers: contentType === undefined ? {} : { "content-type": contentType },
        body: JSON.stringify({ count: 3 }),
      });

      expect(response.status).toBe(400);
      expect((await readErrorBody(response)).code).toBe("invalid_request");
      expect(logs.lines).toEqual([]);
    },
  );
});

describe("NUL characters", () => {
  async function postNote(body: unknown): Promise<Response> {
    return await app.request(`${TEST_PREFIX}/notes`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  }

  test("let a note without one through", async () => {
    const response = await postNote({
      title: "Groceries",
      tags: { shop: ["food", "weekly"] },
    });

    expect(response.status).toBe(204);
  });

  test("answer 400 invalid_request with the path of a body text that holds one", async () => {
    const response = await postNote({
      title: "Groceries",
      tags: { shop: ["food", "week ly"] },
    });

    expect(response.status).toBe(400);

    const body = await readErrorBody(response);

    expect(body.code).toBe("invalid_request");
    expect(body.message).toStartWith("The request is invalid (json.tags.shop.1: ");
  });

  test("answer 400 invalid_request to a key of the body that holds one", async () => {
    const response = await postNote({
      title: "Groceries",
      tags: { "sh op": [] },
    });

    expect(response.status).toBe(400);
    expect((await readErrorBody(response)).code).toBe("invalid_request");
  });

  test.each([`${TEST_PREFIX}/notes%00`, `${TEST_PREFIX}/notes?draft=%00`])(
    "answer 400 invalid_request to a URL that holds one: %s",
    async (path) => {
      const response = await app.request(path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title: "Groceries",
          tags: {},
        }),
      });

      expect(response.status).toBe(400);
      expect((await readErrorBody(response)).code).toBe("invalid_request");
    },
  );
});

describe("thrown errors", () => {
  let logs: CapturedLogs;

  beforeEach(() => {
    logs = captureLogs("info");
  });

  afterEach(stopCapturingLogs);

  test("answer a business error with its code and the status declared for it", async () => {
    const response = await app.request(`${TEST_PREFIX}/deleted`);

    expect(response.status).toBe(410);
    expect(await readErrorBody(response)).toEqual({
      code: "group_deleted",
      message: "The group was deleted.",
    });
  });

  test("answer limit_reached with HTTP 409", async () => {
    const response = await app.request(`${TEST_PREFIX}/limit-reached`);

    expect(response.status).toBe(409);
    expect(await readErrorBody(response)).toEqual({
      code: "limit_reached",
      message: "The expense already has the maximum number of photos.",
    });
  });

  test("answer name_taken with HTTP 409", async () => {
    const response = await app.request(`${TEST_PREFIX}/name-taken`);

    expect(response.status).toBe(409);
    expect(await readErrorBody(response)).toEqual({
      code: "name_taken",
      message: "The name is already used in the group.",
    });
  });

  test("log an unexpected error and answer 500 internal_error without its details", async () => {
    const response = await app.request(`${TEST_PREFIX}/crash`);
    const text = await response.text();

    expect(response.status).toBe(500);
    expect(text).not.toContain(SECRET);
    expect(errorBodySchema.parse(JSON.parse(text))).toEqual({
      code: "internal_error",
      message: INTERNAL_ERROR_MESSAGE,
    });
    expect(logs.lines).toHaveLength(1);

    const [line] = logs.parsed();

    expect(line?.level).toBe("ERROR");
    expect(line?.message).toContain(`GET ${TEST_PREFIX}/crash`);
    expect(logs.lines[0]).toContain(SECRET);
  });

  test("log an unexpected error with the pattern of its route, never the token of its path", async () => {
    const response = await app.request(`${TEST_PREFIX}/crash/${PATH_TOKEN}`);

    expect(response.status).toBe(500);
    expect(logs.lines).toHaveLength(1);
    expect(logs.parsed()[0]?.message).toBe(`Unexpected error while handling GET ${TEST_PREFIX}/crash/:token.`);
    expect(logs.lines[0]).not.toContain(PATH_TOKEN);
  });

  test("log an unexpected error without the values of its masked fields, nested or in its cause", async () => {
    const response = await app.request(`${TEST_PREFIX}/crash-with-secrets`);

    expect(response.status).toBe(500);
    expect(logs.lines).toHaveLength(1);
    expect(logs.lines[0]).toContain("The session is invalid.");

    for (const secret of Object.values(MASKED_SECRETS)) {
      expect(logs.lines[0]).not.toContain(secret);
    }
  });
});

describe("HTTP exceptions", () => {
  let logs: CapturedLogs;

  beforeEach(() => {
    logs = captureLogs("info");
  });

  afterEach(stopCapturingLogs);

  test("answer 413 payload_too_large for a body over the limit of bodyLimit, without logging it", async () => {
    const response = await app.request(`${TEST_PREFIX}/limited`, {
      method: "POST",
      body: "x".repeat(BODY_LIMIT_BYTES + 1),
    });

    expect(response.status).toBe(413);
    expect(await readErrorBody(response)).toEqual({
      code: "payload_too_large",
      message: "The request body is larger than the limit of its route.",
    });
    expect(logs.lines).toEqual([]);
  });

  test("let a body within the limit of bodyLimit through", async () => {
    const response = await app.request(`${TEST_PREFIX}/limited`, {
      method: "POST",
      body: "x".repeat(BODY_LIMIT_BYTES),
    });

    expect(response.status).toBe(204);
  });

  test("answer a 401 raised by a middleware with unauthenticated, its message and its headers", async () => {
    const response = await app.request(`${TEST_PREFIX}/unauthenticated`);

    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toBe("Bearer");
    expect(await readErrorBody(response)).toEqual({
      code: "unauthenticated",
      message: "The request is not authenticated (Missing bearer token).",
    });
  });

  test("answer a 429 raised by a middleware with rate_limited and its headers", async () => {
    const response = await app.request(`${TEST_PREFIX}/rate-limited`);

    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe(RETRY_AFTER_SECONDS);
    expect(await readErrorBody(response)).toEqual({
      code: "rate_limited",
      message: "Too many requests were sent; retry later.",
    });
  });

  test("log an exception whose status has no code and answer 500 internal_error without its details", async () => {
    const response = await app.request(`${TEST_PREFIX}/teapot`);
    const text = await response.text();

    expect(response.status).toBe(500);
    expect(text).not.toContain(SECRET);
    expect(errorBodySchema.parse(JSON.parse(text))).toEqual({
      code: "internal_error",
      message: INTERNAL_ERROR_MESSAGE,
    });
    expect(logs.lines).toHaveLength(1);
    expect(logs.lines[0]).toContain(SECRET);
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
