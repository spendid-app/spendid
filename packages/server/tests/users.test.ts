import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { z } from "@hono/zod-openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { DISPLAY_NAME_LENGTH } from "@spendid/shared";
import { migrateToLatest } from "../src/db/migrator";
import { errorBodySchema } from "../src/models/error";
import { userSchema } from "../src/models/users";
import { DATABASE_KINDS, openEmptyDatabase } from "./db/databases";
import type { TestDatabase } from "./db/databases";
import {
  FOREIGN_ORIGIN,
  WEB_ORIGIN,
  bearer,
  createAccountsApp,
  getProfileWith,
  signInForToken,
  signUp,
} from "./accounts";

const documentSchema = z.object({ paths: z.record(z.string(), z.record(z.string(), z.unknown())) });

async function errorCode(response: Response): Promise<string> {
  return errorBodySchema.parse(await response.json()).code;
}

describe.each(DATABASE_KINDS)("profile routes on %s", (kind) => {
  let database: TestDatabase;
  let app: OpenAPIHono;
  let token: string;

  async function patchProfile(body: unknown, headers: Readonly<Record<string, string>> = {}): Promise<Response> {
    return await app.request("/v1/users/me", {
      method: "PATCH",
      headers: {
        "content-type": "application/json",
        ...bearer(token),
        ...headers,
      },
      body: JSON.stringify(body),
    });
  }

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
    app = createAccountsApp(database, { rateLimits: {} });
    await signUp(app);
    token = await signInForToken(app);
  });

  afterAll(async () => {
    await database.destroy();
  });

  test("GET /v1/users/me returns the profile of the signed-in account", async () => {
    const response = await getProfileWith(app, token);
    const profile = userSchema.parse(await response.json());

    expect(response.status).toBe(200);
    expect(profile).toMatchObject({
      displayName: "Alice",
      locale: "en-US",
      avatarUrl: null,
    });
  });

  test("GET and PATCH /v1/users/me answer 401 unauthenticated without a session", async () => {
    const get = await app.request("/v1/users/me");
    const patch = await app.request("/v1/users/me", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ displayName: "Mallory" }),
    });

    expect([get.status, patch.status]).toEqual([401, 401]);
    expect([await errorCode(get), await errorCode(patch)]).toEqual(["unauthenticated", "unauthenticated"]);
  });

  test("PATCH /v1/users/me changes the display name and the language, without a log row", async () => {
    const response = await patchProfile({
      displayName: "  Alice B.  ",
      locale: "fr-fr",
    });
    const profile = userSchema.parse(await response.json());
    const logRows = await database.db.selectFrom("change_log").selectAll().execute();

    expect(response.status).toBe(200);
    expect(profile).toMatchObject({
      displayName: "Alice B.",
      locale: "fr-FR",
    });
    expect(userSchema.parse(await (await getProfileWith(app, token)).json())).toEqual(profile);
    expect(logRows).toEqual([]);
  });

  test("PATCH /v1/users/me changes one field and keeps the other", async () => {
    await patchProfile({ locale: "en-US" });

    const response = await patchProfile({ displayName: "Alice" });

    expect(userSchema.parse(await response.json())).toMatchObject({
      displayName: "Alice",
      locale: "en-US",
    });
  });

  test.each([
    ["an empty display name", { displayName: "" }],
    ["a blank display name", { displayName: "   " }],
    ["a display name over 60 characters", { displayName: "n".repeat(DISPLAY_NAME_LENGTH.max + 1) }],
    ["a locale that is not a language tag", { locale: "not a locale" }],
    ["no field", {}],
  ])("PATCH /v1/users/me refuses %s with 400 invalid_request", async (_case, body) => {
    const response = await patchProfile(body);

    expect(response.status).toBe(400);
    expect(await errorCode(response)).toBe("invalid_request");
  });

  test("PATCH /v1/users/me accepts a display name of exactly 60 characters", async () => {
    const displayName = "n".repeat(DISPLAY_NAME_LENGTH.max);
    const response = await patchProfile({ displayName });

    expect(response.status).toBe(200);
    expect(userSchema.parse(await response.json()).displayName).toBe(displayName);
  });

  test("PATCH /v1/users/me from an origin that is not allowed answers 403 forbidden", async () => {
    const foreign = await patchProfile({ displayName: "Mallory" }, { origin: FOREIGN_ORIGIN });
    const allowed = await patchProfile({ displayName: "Alice" }, { origin: WEB_ORIGIN });

    expect(foreign.status).toBe(403);
    expect(await errorCode(foreign)).toBe("forbidden");
    expect(allowed.status).toBe(200);
  });

  test("better-auth's own profile route is not served", async () => {
    const response = await app.request("/auth/update-user", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...bearer(token),
      },
      body: JSON.stringify({ name: "n".repeat(DISPLAY_NAME_LENGTH.max + 1) }),
    });

    expect(response.status).toBe(404);
  });

  test("GET /v1/doc lists GET and PATCH /users/me", async () => {
    const response = await app.request("/v1/doc");
    const document = documentSchema.parse(await response.json());

    expect(Object.keys(document.paths["/users/me"] ?? {}).toSorted()).toEqual(["get", "patch"]);
  });
});
