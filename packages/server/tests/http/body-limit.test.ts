import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { z } from "@hono/zod-openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { DEFAULT_SERVER_LIMITS, DESCRIPTION_LENGTH } from "@spendid/shared";
import type { ServerLimits } from "@spendid/shared";
import { AUTH_PREFIX } from "../../src/auth/paths";
import { AUTH_BODY_LIMIT_BYTES, routeBodyLimitBytes } from "../../src/body-limits";
import { migrateToLatest } from "../../src/db/migrator";
import { DEFAULT_BODY_LIMIT_BYTES } from "../../src/middlewares/body-limit";
import type { GroupExport } from "../../src/models/group-export";
import { maxGroupImportBytes } from "../../src/models/group-import-size";
import { defineRoute, listRoutePolicies } from "../../src/routes/route-policy";
import type { DeclaredRoutePolicy } from "../../src/routes/route-policy";
import { serveOptions } from "../../src/server";
import { API_PREFIX, OPENAPI_DOC_PATH } from "../../src/utils/openapi";
import { WEB_ORIGIN, bearer, createAccountsApp, createOfflineApp, signUpAccount } from "../support/accounts";
import type { TestAccount } from "../support/accounts";
import { DATABASE_KINDS, openEmptyDatabase } from "../db/databases";
import type { TestDatabase } from "../db/databases";
import { errorCode } from "../support/error-body";
import { soloGroupBody } from "../support/group-api";
import { fixedIdSequence } from "../support/ids";
import { SETUP_TIMEOUT_MS } from "../support/timeouts";

/** Path of the creation of a group: an ordinary JSON route, under the default body limit. */
const GROUPS_PATH = `${API_PREFIX}/groups`;

/** Path of the import of a group, whose body limit follows the limits of the instance. */
const IMPORT_PATH = `${API_PREFIX}/groups/import`;

/** Path of the sign-in, under the body limit of the authentication. */
const SIGN_IN_PATH = `${AUTH_PREFIX}/sign-in/email`;

/** Value of every parameter of a path, in requests that are refused or let through before any route reads it. */
const ANY_PARAMETER = "0190a5c0-0000-7000-8000-000000000001";

/** Bytes of each chunk of a body sent in chunks. */
const CHUNK_BYTES = 64 * 1024;

/** Bytes of a body sent in chunks to a route before its sender is checked: far above the default limit. */
const UNREAD_BODY_BYTES = 4 * DEFAULT_BODY_LIMIT_BYTES;

/** Limits of an instance whose import limit is a little above the default body limit. */
const IMPORT_LIMITS: ServerLimits = { ...DEFAULT_SERVER_LIMITS, participantsPerGroup: 2, expensesPerGroup: 200 };

/** Expenses of an export, with descriptions at their widest JSON, beyond the default body limit. */
const EXPENSES_BEYOND_DEFAULT_LIMIT = 200;

/** Description at its longest, in the character that JSON writes the longest: a control character, 6 bytes. */
const WIDEST_DESCRIPTION = "\u0001".repeat(DESCRIPTION_LENGTH.max);

/** Operation of the served OpenAPI document: its body, if it takes one, and its responses. */
const operationSchema = z.object({ requestBody: z.unknown().optional(), responses: z.record(z.string(), z.unknown()) });

const documentSchema = z.object({ paths: z.record(z.string(), z.record(z.string(), operationSchema)) });

/** How a request sends its body: with its length declared (`Content-Length`), or in chunks without it. */
type Framing = "declared" | "chunked";

/** Route of the served document that takes a body, and what a body above its limit got. */
type BodyRoute = {
  readonly method: string;
  readonly path: string;
  readonly declares413: boolean;
  readonly statusAbove: number;
  readonly refusedAtLimit: boolean;
};

const nextId = fixedIdSequence();

/** Body of the creation of a group, padded with spaces, which JSON allows, to the given size. */
function groupBodyOf(bytes: number): string {
  const body = JSON.stringify(soloGroupBody("Owner", { id: nextId(), title: "Padded", currencyCode: "EUR" }));

  return body.padEnd(bytes, " ");
}

/** Import of a group of one participant and many expenses whose JSON is larger than the default body limit. */
function importBeyondDefaultLimit(): string {
  const participantId = nextId();
  const groupExport: GroupExport = {
    format: "spendid.group",
    version: 1,
    exportedAt: "2026-07-14T09:30:00.000Z",
    group: { title: "Big", description: null, icon: null, currencyCode: "EUR" },
    participants: [{ id: participantId, name: "Solo", archived: false }],
    categories: [],
    expenses: Array.from({ length: EXPENSES_BEYOND_DEFAULT_LIMIT }, () => ({
      id: nextId(),
      type: "expense" as const,
      title: "Coffee",
      description: WIDEST_DESCRIPTION,
      date: "2026-05-01",
      amountMinor: 1,
      splitMethod: "even" as const,
      categoryId: null,
      payers: [{ participantId, amountMinor: 1 }],
      shares: [{ participantId, shareMinor: 1 }],
    })),
  };

  return JSON.stringify({ export: groupExport, participantId });
}

/** Streams bytes in chunks, and counts how many of them the reader pulled. */
class ChunkedBody {
  pulled = 0;

  readonly stream: ReadableStream<Uint8Array>;

  constructor(bytes: Uint8Array) {
    this.stream = new ReadableStream<Uint8Array>({
      pull: (controller): void => {
        if (this.pulled >= bytes.byteLength) {
          controller.close();

          return;
        }

        controller.enqueue(bytes.subarray(this.pulled, this.pulled + CHUNK_BYTES));
        this.pulled = Math.min(this.pulled + CHUNK_BYTES, bytes.byteLength);
      },
    });
  }
}

/** Sends a JSON body over HTTP, with its length or in chunks, as the web client of the instance. */
async function sendJson(url: URL, token: string, content: string, framing: Framing): Promise<Response> {
  const headers = { origin: WEB_ORIGIN, "content-type": "application/json", ...bearer(token) };

  if (framing === "declared") {
    return await fetch(url, { method: "POST", headers, body: content });
  }

  return await fetch(url, {
    method: "POST",
    headers,
    body: new ChunkedBody(new TextEncoder().encode(content)).stream,
    duplex: "half",
  });
}

/** Declares a body of the given length, which a body limit refuses or lets through without reading it. */
function declaredBodyOf(method: string, bytes: number): RequestInit {
  return { method, headers: { origin: WEB_ORIGIN, "content-length": String(bytes) }, body: "{}" };
}

function limitOf(routes: readonly DeclaredRoutePolicy[], method: string, path: string): number {
  const route = routes.find(
    (candidate) =>
      candidate.method === method.toUpperCase() &&
      candidate.path === `${API_PREFIX}${path.replaceAll(/\{(\w+)\}/g, ":$1")}`,
  );

  return route?.policy.bodyLimit === undefined
    ? DEFAULT_BODY_LIMIT_BYTES
    : routeBodyLimitBytes(route.policy.bodyLimit, IMPORT_LIMITS);
}

describe("the body limit of a route mounted after the application is built", () => {
  test("is that of its policy", async () => {
    const app = createOfflineApp();
    const path = `${API_PREFIX}/probes/late`;

    app.openapi(
      defineRoute(
        { access: "public", bodyLimit: "attachment-upload" },
        { method: "post", path, responses: { 204: { description: "Received." } } },
      ),
      (c) => c.body(null, 204),
    );

    const response = await app.request(path, declaredBodyOf("POST", DEFAULT_BODY_LIMIT_BYTES + 1));

    expect(response.status).toBe(204);
  });
});

describe.each(DATABASE_KINDS)("body limits on %s", (kind) => {
  let database: TestDatabase;
  let app: OpenAPIHono;
  let account: TestAccount;
  let server: Bun.Server<undefined>;

  async function bodyRoutes(): Promise<BodyRoute[]> {
    const declared = listRoutePolicies(app);
    const document = documentSchema.parse(await (await app.request(`${API_PREFIX}${OPENAPI_DOC_PATH}`)).json());
    const routes: BodyRoute[] = [];

    for (const [path, operations] of Object.entries(document.paths)) {
      for (const [method, operation] of Object.entries(operations)) {
        if (operation.requestBody === undefined) {
          continue;
        }

        const url = `${API_PREFIX}${path.replaceAll(/\{\w+\}/g, ANY_PARAMETER)}`;
        const limit = limitOf(declared, method, path);
        const above = await app.request(url, declaredBodyOf(method.toUpperCase(), limit + 1));
        const atLimit = await app.request(url, declaredBodyOf(method.toUpperCase(), limit));

        routes.push({
          method,
          path,
          declares413: "413" in operation.responses,
          statusAbove: above.status,
          refusedAtLimit: atLimit.status === 413,
        });
      }
    }

    return routes;
  }

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
    app = createAccountsApp(database, { rateLimits: {} }, { limits: IMPORT_LIMITS });
    account = await signUpAccount(app, database, "Sender");
    server = Bun.serve(serveOptions(0, app.fetch, IMPORT_LIMITS));
  }, SETUP_TIMEOUT_MS);

  afterAll(async () => {
    await server.stop(true);
    await database.destroy();
  });

  test.each<Framing>(["declared", "chunked"])(
    "answers 413 payload_too_large to a body 1 byte above 1 MiB on an ordinary JSON route, its length %s",
    async (framing) => {
      const response = await sendJson(
        new URL(GROUPS_PATH, server.url),
        account.token,
        groupBodyOf(DEFAULT_BODY_LIMIT_BYTES + 1),
        framing,
      );

      expect([response.status, await errorCode(response)]).toEqual([413, "payload_too_large"]);
    },
  );

  test.each<Framing>(["declared", "chunked"])(
    "accepts a body of exactly 1 MiB on an ordinary JSON route, its length %s",
    async (framing) => {
      const response = await sendJson(
        new URL(GROUPS_PATH, server.url),
        account.token,
        groupBodyOf(DEFAULT_BODY_LIMIT_BYTES),
        framing,
      );

      expect(response.status).toBe(201);
    },
  );

  test.each<Framing>(["declared", "chunked"])(
    "accepts an import above 1 MiB within the limit of the instance, its length %s",
    async (framing) => {
      const body = importBeyondDefaultLimit();

      expect(Buffer.byteLength(body)).toBeGreaterThan(DEFAULT_BODY_LIMIT_BYTES);
      expect(Buffer.byteLength(body)).toBeLessThanOrEqual(maxGroupImportBytes(IMPORT_LIMITS));

      const response = await sendJson(new URL(IMPORT_PATH, server.url), account.token, body, framing);

      expect(response.status).toBe(201);
    },
  );

  test.each<Framing>(["declared", "chunked"])(
    "answers 413 payload_too_large to an import 1 byte above the limit of the instance, its length %s",
    async (framing) => {
      const limit = maxGroupImportBytes(IMPORT_LIMITS);
      const response = await sendJson(new URL(IMPORT_PATH, server.url), account.token, "x".repeat(limit + 1), framing);

      expect(limit).toBeGreaterThan(DEFAULT_BODY_LIMIT_BYTES);
      expect([response.status, await errorCode(response)]).toEqual([413, "payload_too_large"]);
    },
  );

  test("reads nothing of a body sent in chunks to the import before the session is checked", async () => {
    const body = new ChunkedBody(new Uint8Array(UNREAD_BODY_BYTES));
    const response = await app.request(IMPORT_PATH, {
      method: "POST",
      headers: { origin: WEB_ORIGIN, "content-type": "application/json" },
      body: body.stream,
      duplex: "half",
    });

    expect(response.status).toBe(401);
    expect(body.pulled).toBeLessThan(DEFAULT_BODY_LIMIT_BYTES);
  });

  test("reads nothing of a body sent in chunks to the attachments of a group the account is not a member of", async () => {
    const body = new ChunkedBody(new Uint8Array(UNREAD_BODY_BYTES));
    const response = await app.request(`${GROUPS_PATH}/${ANY_PARAMETER}/expenses/${ANY_PARAMETER}/attachments`, {
      method: "POST",
      headers: { origin: WEB_ORIGIN, "content-type": "application/json", ...bearer(account.token) },
      body: body.stream,
      duplex: "half",
    });

    expect(response.status).toBe(404);
    expect(body.pulled).toBeLessThan(DEFAULT_BODY_LIMIT_BYTES);
  });

  test.each<Framing>(["declared", "chunked"])(
    "keeps the lower limit of the authentication, below 1 MiB, its length %s",
    async (framing) => {
      const limit = AUTH_BODY_LIMIT_BYTES;
      const response = await sendJson(
        new URL(SIGN_IN_PATH, server.url),
        account.token,
        groupBodyOf(limit + 1),
        framing,
      );

      expect(limit).toBeLessThan(DEFAULT_BODY_LIMIT_BYTES);
      expect([response.status, await errorCode(response)]).toEqual([413, "payload_too_large"]);
    },
  );

  test("refuses a body declared above its limit on every route that takes one, before any check of the sender, and declares 413", async () => {
    const routes = await bodyRoutes();

    expect(routes.length).toBeGreaterThan(
      listRoutePolicies(app).filter(({ policy }) => policy.bodyLimit !== undefined).length,
    );
    expect(routes.filter((route) => !route.declares413 || route.statusAbove !== 413 || route.refusedAtLimit)).toEqual(
      [],
    );
  });
});
