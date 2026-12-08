import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { migrateToLatest } from "../src/db/migrator";
import { API_PREFIX } from "../src/utils/openapi";
import {
  ALICE,
  FOREIGN_ORIGIN,
  PASSWORD,
  WEB_ORIGIN,
  bearer,
  createAccountsApp,
  postJson,
  signInForToken,
  signUp,
} from "./accounts";
import { corsHeaderNames } from "./cors-headers";
import { DATABASE_KINDS, openEmptyDatabase } from "./db/databases";
import type { TestDatabase } from "./db/databases";
import { EVENTS_URL } from "./event-stream";

/** Signing up the account of the file hashes a password on each database. */
const SETUP_TIMEOUT_MS = 30_000;

/** A web client hosted away from the instance, as `WEB_URLS` names it. */
const OTHER_WEB_ORIGIN = "https://app.example.org";

const PROFILE_URL = `${API_PREFIX}/users/me`;

/** Headers that a web client sends and that a browser asks leave for. */
const REQUESTED_HEADERS = "authorization,content-type,x-spendid-client";

/** Origins that are not those of a web client of the instance. */
const REFUSED_ORIGINS = [FOREIGN_ORIGIN, "null", "http://spendid.example.com", `${WEB_ORIGIN}.attacker.example.net`];

describe.each(DATABASE_KINDS)("CORS on %s", (kind) => {
  let database: TestDatabase;
  let app: OpenAPIHono;
  let token: string;

  async function preflight(origin: string, url: string = PROFILE_URL): Promise<Response> {
    return await app.request(url, {
      method: "OPTIONS",
      headers: {
        origin,
        "access-control-request-method": "PATCH",
        "access-control-request-headers": REQUESTED_HEADERS,
      },
    });
  }

  async function getFrom(origin: string, url: string, headers: Record<string, string> = {}): Promise<Response> {
    return await app.request(url, {
      headers: {
        origin,
        ...headers,
      },
    });
  }

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
    app = createAccountsApp(database, { allowedOrigins: [WEB_ORIGIN, OTHER_WEB_ORIGIN] });
    await signUp(app);
    token = await signInForToken(app);
  }, SETUP_TIMEOUT_MS);

  afterAll(async () => {
    await database.destroy();
  });

  describe.each([WEB_ORIGIN, OTHER_WEB_ORIGIN])("from the allowed origin %s", (origin) => {
    function expectAllowed(response: Response): void {
      expect(response.headers.get("access-control-allow-origin")).toBe(origin);
      expect(response.headers.get("access-control-allow-credentials")).toBe("true");
      expect(response.headers.get("vary")).toContain("Origin");
    }

    test("a preflight succeeds without a session", async () => {
      const response = await preflight(origin);

      expect(response.status).toBe(204);
      expectAllowed(response);
      expect(response.headers.get("access-control-allow-methods")?.split(",")).toEqual(
        expect.arrayContaining(["GET", "POST", "PUT", "PATCH", "DELETE"]),
      );
      expect(response.headers.get("access-control-allow-headers")).toBe(REQUESTED_HEADERS);
      expect(response.headers.get("access-control-max-age")).toBe("600");
    });

    test("a request succeeds and may read the headers the API answers with", async () => {
      const response = await getFrom(origin, PROFILE_URL, bearer(token));

      expect(response.status).toBe(200);
      expectAllowed(response);
      expect(response.headers.get("access-control-expose-headers")?.split(",")).toEqual([
        "content-disposition",
        "etag",
        "retry-after",
        "set-auth-token",
      ]);
    });

    test("a sign-in succeeds and may read its token", async () => {
      const response = await postJson(
        app,
        "/auth/sign-in/email",
        {
          email: ALICE.email,
          password: PASSWORD,
        },
        { origin },
      );

      expect(response.status).toBe(200);
      expectAllowed(response);
      expect(response.headers.get("access-control-expose-headers")).toContain("set-auth-token");
    });

    test("an error is readable: no session, unknown route, body too large", async () => {
      const unauthorized = await getFrom(origin, PROFILE_URL);
      const unknown = await getFrom(origin, `${API_PREFIX}/nowhere`);
      const tooLarge = await postJson(app, "/auth/sign-in/email", { email: "a".repeat(100_000) }, { origin });

      expect([unauthorized.status, unknown.status, tooLarge.status]).toEqual([401, 404, 413]);

      for (const response of [unauthorized, unknown, tooLarge]) {
        expectAllowed(response);
      }
    });

    test("the event stream is readable", async () => {
      const response = await getFrom(origin, EVENTS_URL, bearer(token));

      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toBe("text/event-stream");
      expectAllowed(response);
      await response.body?.cancel();
    });
  });

  describe.each(REFUSED_ORIGINS)("from the refused origin %s", (origin) => {
    test("a preflight gets no CORS header", async () => {
      const response = await preflight(origin);

      expect(response.status).not.toBe(204);
      expect(corsHeaderNames(response)).toEqual([]);
    });

    test("no response gets a CORS header: success, error, event stream", async () => {
      const success = await getFrom(origin, PROFILE_URL, bearer(token));
      const unauthorized = await getFrom(origin, PROFILE_URL);
      const stream = await getFrom(origin, EVENTS_URL, bearer(token));

      expect([success.status, unauthorized.status, stream.status]).toEqual([200, 401, 200]);

      for (const response of [success, unauthorized, stream]) {
        expect(corsHeaderNames(response)).toEqual([]);
        expect(response.headers.get("vary")).toContain("Origin");
      }

      await stream.body?.cancel();
    });
  });

  test("a sign-in without an origin, as the mobile app sends it, gets its token and no CORS header", async () => {
    const response = await app.request("/auth/sign-in/email", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email: ALICE.email,
        password: PASSWORD,
      }),
    });

    expect(response.status).toBe(200);
    expect(response.headers.get("set-auth-token")).not.toBeNull();
    expect(corsHeaderNames(response)).toEqual([]);
  });
});
