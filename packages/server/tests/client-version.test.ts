import { describe, expect, test } from "bun:test";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { createApp } from "../src/app";
import { CLIENT_HEADER } from "../src/middlewares/client-version";
import { errorBodySchema } from "../src/models/error";
import { API_PREFIX } from "../src/utils/openapi";

const MIN_CLIENT_VERSION = "1.4.0";

const GROUP_ID = "01936b2e-8f6c-7c3a-9d4e-1f2a3b4c5d6e";

/** Synchronization routes, which only recent enough clients may call. */
const SYNC_ROUTES = ["snapshot", "changes", "mutations"] as const;

function createTestApp(minClientVersion: string | undefined): OpenAPIHono {
  const app = createApp({ minClientVersion });

  for (const route of SYNC_ROUTES) {
    app.all(`${API_PREFIX}/groups/:groupId/${route}`, (c) => c.body(null, 204));
  }

  app.get(`${API_PREFIX}/groups/:groupId/other`, (c) => c.body(null, 204));

  return app;
}

const app = createTestApp(MIN_CLIENT_VERSION);

async function requestSync(route: string, header?: string, testApp: OpenAPIHono = app): Promise<Response> {
  return await testApp.request(`${API_PREFIX}/groups/${GROUP_ID}/${route}`, {
    headers: header === undefined ? {} : { [CLIENT_HEADER]: header },
  });
}

async function errorCode(response: Response): Promise<string> {
  return errorBodySchema.parse(await response.json()).code;
}

const OLDER_VERSIONS = ["1.3.9", "0.9.0", "1.0.12"];

const ACCEPTED_VERSIONS = [MIN_CLIENT_VERSION, "1.4.1", "1.10.0", "2.0.0"];

const MALFORMED_HEADERS = ["android", "1.4.0", "android/1.4", "android/1.4.0-beta", "Android/1.4.0", "android 1.4.0"];

describe.each(SYNC_ROUTES)("x-spendid-client on %s", (route) => {
  test.each(OLDER_VERSIONS)("answers 426 client_too_old for version %s, below MIN_CLIENT_VERSION", async (version) => {
    const response = await requestSync(route, `android/${version}`);

    expect(response.status).toBe(426);
    expect(await errorCode(response)).toBe("client_too_old");
  });

  test.each(ACCEPTED_VERSIONS)("lets version %s through", async (version) => {
    expect((await requestSync(route, `android/${version}`)).status).toBe(204);
  });

  test("lets a request without the header through", async () => {
    expect((await requestSync(route)).status).toBe(204);
  });

  test.each(MALFORMED_HEADERS)("answers 400 invalid_request for the malformed header %s", async (header) => {
    const response = await requestSync(route, header);

    expect(response.status).toBe(400);
    expect(await errorCode(response)).toBe("invalid_request");
  });

  test("lets every version through without MIN_CLIENT_VERSION", async () => {
    expect((await requestSync(route, "android/0.0.1", createTestApp(undefined))).status).toBe(204);
  });
});

describe("x-spendid-client on other routes", () => {
  test("is not checked", async () => {
    expect((await requestSync("other", "android/0.0.1")).status).toBe(204);
    expect((await requestSync("other", "malformed")).status).toBe(204);
  });
});
