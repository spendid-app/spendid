import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { createApp } from "../src/app";
import { migrateToLatest } from "../src/db/migrator";
import { API_PREFIX } from "../src/utils/openapi";
import { WEB_ORIGIN, bearer, createAccountsApp, signInForToken, signUp } from "./accounts";
import { DATABASE_KINDS, openEmptyDatabase } from "./db/databases";
import type { TestDatabase } from "./db/databases";
import { EVENTS_URL } from "./event-stream";

/** Signing up the account of the file hashes a password on each database. */
const SETUP_TIMEOUT_MS = 30_000;

/** Security headers of every response, with their exact values. */
const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  "content-security-policy":
    "default-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; object-src 'none'",
  "referrer-policy": "no-referrer",
  "permissions-policy": "camera=(), geolocation=(), microphone=(), payment=(), usb=()",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "cross-origin-opener-policy": "same-origin",
  "cross-origin-resource-policy": "same-site",
};

function expectSecurityHeaders(response: Response): void {
  expect(Object.fromEntries(response.headers)).toMatchObject(SECURITY_HEADERS);
  // Only the reverse proxy knows whether the instance is served over TLS alone.
  expect(response.headers.get("strict-transport-security")).toBeNull();
}

describe("security headers without accounts", () => {
  test("are sent by a route outside the API and by the public server information", async () => {
    const app = createApp();

    expectSecurityHeaders(await app.request("/health"));
    expectSecurityHeaders(await app.request(`${API_PREFIX}/server`));
  });
});

describe.each(DATABASE_KINDS)("security headers on %s", (kind) => {
  let database: TestDatabase;
  let app: OpenAPIHono;
  let token: string;

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
    app = createAccountsApp(database);
    await signUp(app);
    token = await signInForToken(app);
  }, SETUP_TIMEOUT_MS);

  afterAll(async () => {
    await database.destroy();
  });

  test("are sent by an API response and by a response of the authentication routes", async () => {
    const profile = await app.request(`${API_PREFIX}/users/me`, { headers: bearer(token) });
    const session = await app.request("/auth/get-session", { headers: bearer(token) });

    expect([profile.status, session.status]).toEqual([200, 200]);
    expectSecurityHeaders(profile);
    expectSecurityHeaders(session);
  });

  test("are sent by error responses: no session, unknown route, foreign write", async () => {
    const unauthorized = await app.request(`${API_PREFIX}/users/me`);
    const unknown = await app.request("/nowhere");
    const forbidden = await app.request(`${API_PREFIX}/groups`, {
      method: "POST",
      headers: { origin: "https://attacker.example.net" },
    });

    expect([unauthorized.status, unknown.status, forbidden.status]).toEqual([401, 404, 403]);

    for (const response of [unauthorized, unknown, forbidden]) {
      expectSecurityHeaders(response);
    }
  });

  test("are sent by the event stream and by a preflight", async () => {
    const stream = await app.request(EVENTS_URL, { headers: bearer(token) });
    const preflight = await app.request(EVENTS_URL, {
      method: "OPTIONS",
      headers: {
        origin: WEB_ORIGIN,
        "access-control-request-method": "GET",
      },
    });

    expect([stream.status, preflight.status]).toEqual([200, 204]);
    expectSecurityHeaders(stream);
    expectSecurityHeaders(preflight);
    await stream.body?.cancel();
  });
});
