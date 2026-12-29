import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { z } from "@hono/zod-openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { DEFAULT_SERVER_LIMITS } from "@spendid/shared";
import { AUTH_PREFIX } from "../../src/auth/paths";
import { AUTH_BODY_LIMIT_BYTES, routeBodyLimitBytes } from "../../src/body-limits";
import { migrateToLatest } from "../../src/db/migrator";
import { DEFAULT_BODY_LIMIT_BYTES } from "../../src/middlewares/body-limit";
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
import { photoOfAtLeast, uploadForm } from "../support/images";
import { SETUP_TIMEOUT_MS } from "../support/timeouts";

/** Path of the creation of a group: an ordinary JSON route, under the default body limit. */
const GROUPS_PATH = `${API_PREFIX}/groups`;

/** Path of the upload of a profile photo, whose body limit is above the default one. */
const AVATAR_PATH = `${API_PREFIX}/users/me/avatar`;

/** Path of the sign-in, under the body limit of the authentication. */
const SIGN_IN_PATH = `${AUTH_PREFIX}/sign-in/email`;

/** Value of every parameter of a path, in requests that are refused or let through before any route reads it. */
const ANY_PARAMETER = "0190a5c0-0000-7000-8000-000000000001";

/** Bytes of each chunk of a body sent in chunks. */
const CHUNK_BYTES = 64 * 1024;

/** Bytes of a body sent in chunks to a route before its sender is checked: far above the default limit. */
const UNREAD_BODY_BYTES = 4 * DEFAULT_BODY_LIMIT_BYTES;

/** Operation of the served OpenAPI document: its body, if it takes one, and its responses. */
const operationSchema = z.object({ requestBody: z.unknown().optional(), responses: z.record(z.string(), z.unknown()) });

const documentSchema = z.object({ paths: z.record(z.string(), z.record(z.string(), operationSchema)) });

/** How a request sends its body: with its length declared (`Content-Length`), or in chunks without it. */
type Framing = "declared" | "chunked";

/** A body as its bytes, with the method and the media type of its request. */
type SentBody = {
  readonly method: string;
  readonly contentType: string;
  readonly content: Uint8Array<ArrayBuffer>;
};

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

/** Sends a body over HTTP, with its length or in chunks, as the web client of the instance. */
async function sendBody(url: URL, token: string, body: SentBody, framing: Framing): Promise<Response> {
  const { method, contentType, content } = body;
  const headers = { origin: WEB_ORIGIN, "content-type": contentType, ...bearer(token) };

  if (framing === "declared") {
    return await fetch(url, { method, headers, body: content });
  }

  return await fetch(url, { method, headers, body: new ChunkedBody(content).stream, duplex: "half" });
}

/** Sends a JSON body over HTTP, with its length or in chunks. */
async function sendJson(url: URL, token: string, json: string, framing: Framing): Promise<Response> {
  const content = new TextEncoder().encode(json);

  return await sendBody(url, token, { method: "POST", contentType: "application/json", content }, framing);
}

/** Encodes the multipart body that uploads a photo, to send its bytes with either framing. */
async function photoBody(photo: Uint8Array<ArrayBuffer>): Promise<SentBody> {
  const encoded = new Response(uploadForm(photo));

  return {
    method: "PUT",
    contentType: encoded.headers.get("content-type") ?? "",
    content: new Uint8Array(await encoded.arrayBuffer()),
  };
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
    : routeBodyLimitBytes(route.policy.bodyLimit, DEFAULT_SERVER_LIMITS);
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
    app = createAccountsApp(database, { rateLimits: {} });
    account = await signUpAccount(app, database, "Sender");
    server = Bun.serve(serveOptions(0, app.fetch));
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
    "accepts an upload above 1 MiB within the limit of its route, its length %s",
    async (framing) => {
      const body = await photoBody(await photoOfAtLeast(DEFAULT_BODY_LIMIT_BYTES + 1));
      const response = await sendBody(new URL(AVATAR_PATH, server.url), account.token, body, framing);

      expect(response.status).toBe(200);
    },
  );

  test.each<Framing>(["declared", "chunked"])(
    "answers 413 payload_too_large to an upload 1 byte above the limit of its route, its length %s",
    async (framing) => {
      const limit = routeBodyLimitBytes("avatar-upload", DEFAULT_SERVER_LIMITS);
      const body = { ...(await photoBody(new Uint8Array(1))), content: new Uint8Array(limit + 1) };
      const response = await sendBody(new URL(AVATAR_PATH, server.url), account.token, body, framing);

      expect(limit).toBeGreaterThan(DEFAULT_BODY_LIMIT_BYTES);
      expect([response.status, await errorCode(response)]).toEqual([413, "payload_too_large"]);
    },
  );

  test("reads nothing of an upload sent in chunks before the session is checked", async () => {
    const body = new ChunkedBody(new Uint8Array(UNREAD_BODY_BYTES));
    const response = await app.request(AVATAR_PATH, {
      method: "PUT",
      headers: { origin: WEB_ORIGIN, "content-type": "multipart/form-data; boundary=unread" },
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
