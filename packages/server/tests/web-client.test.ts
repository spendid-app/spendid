import { describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { AUTH_PREFIX } from "../src/auth/paths";
import { HEALTH_PATH } from "../src/routes/health";
import { READY_PATH } from "../src/routes/readiness";
import {
  HASHED_ASSETS_PATH,
  HASHED_ASSET_CACHE_CONTROL,
  REVALIDATED_CACHE_CONTROL,
  WEB_CLIENT_INDEX,
} from "../src/routes/web-client";
import { API_PREFIX } from "../src/utils/openapi";
import { createOfflineApp } from "./accounts";
import { errorCode } from "./error-body";
import { temporaryFolder } from "./temporary-folders";

const INDEX_PAGE = "<!doctype html><title>spendid</title>";
const ASSET_NAME = "index-Bx3k9f.js";
const ASSET_CONTENT = "console.log('spendid');";
const MANIFEST_NAME = "manifest.webmanifest";

/** Writes a build of the web client as Vite lays it out: the index page, hashed assets, and files kept by name. */
function writeBuild(): string {
  const directory = temporaryFolder("web-client");

  mkdirSync(join(directory, HASHED_ASSETS_PATH));
  writeFileSync(join(directory, WEB_CLIENT_INDEX), INDEX_PAGE);
  writeFileSync(join(directory, HASHED_ASSETS_PATH, ASSET_NAME), ASSET_CONTENT);
  writeFileSync(join(directory, MANIFEST_NAME), "{}");

  return directory;
}

const app = createOfflineApp({ webClientDir: writeBuild() });

async function expectIndexPage(response: Response): Promise<void> {
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toStartWith("text/html");
  expect(response.headers.get("cache-control")).toBe(REVALIDATED_CACHE_CONTROL);
  expect(await response.text()).toBe(INDEX_PAGE);
}

describe("web client", () => {
  test("serves the index page at the root", async () => {
    await expectIndexPage(await app.request("/"));
  });

  test("serves the index page for a client route, at any depth", async () => {
    await expectIndexPage(await app.request("/groups"));
    await expectIndexPage(await app.request("/groups/0193c8a2-5f3e-7d4b-9a1c-2e8f6b4d0a17/balance?panel=participants"));
  });

  test("caches a hashed asset for a year, as immutable", async () => {
    const response = await app.request(`${HASHED_ASSETS_PATH}${ASSET_NAME}`);

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toStartWith("text/javascript");
    expect(response.headers.get("cache-control")).toBe(HASHED_ASSET_CACHE_CONTROL);
    expect(await response.text()).toBe(ASSET_CONTENT);
  });

  test("checks a file kept by its name again at each load", async () => {
    const response = await app.request(`/${MANIFEST_NAME}`);

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe(REVALIDATED_CACHE_CONTROL);
  });

  test("answers 404 for a missing file rather than the index page", async () => {
    const asset = await app.request(`${HASHED_ASSETS_PATH}index-missing.js`);
    const file = await app.request("/missing.png");

    expect([asset.status, file.status]).toEqual([404, 404]);
    expect(await errorCode(asset)).toBe("not_found");
    expect(await errorCode(file)).toBe("not_found");
  });

  test("never shadows a route of the server, known or unknown", async () => {
    const health = await app.request(HEALTH_PATH);
    const ready = await app.request(`${READY_PATH}/nowhere`);
    const server = await app.request(`${API_PREFIX}/server`);
    const unknownApi = await app.request(`${API_PREFIX}/nowhere`);
    const apiRoot = await app.request(API_PREFIX);
    const unknownAuth = await app.request(`${AUTH_PREFIX}/nowhere`);

    expect([health.status, server.status]).toEqual([200, 200]);
    expect(health.headers.get("content-type")).toStartWith("application/json");
    expect(server.headers.get("content-type")).toStartWith("application/json");
    expect([ready.status, unknownApi.status, apiRoot.status]).toEqual([404, 404, 404]);
    expect(await errorCode(unknownApi)).toBe("not_found");
    expect(await errorCode(apiRoot)).toBe("not_found");
    // better-auth answers its own paths; over a database that never connects, with an error.
    expect(await unknownAuth.text()).not.toBe(INDEX_PAGE);
  });

  test("serves a file only to a read", async () => {
    const write = await app.request("/groups", { method: "POST" });

    expect(write.status).toBe(404);
    expect(await errorCode(write)).toBe("not_found");
  });

  test("refuses a path that leaves the folder of the build", async () => {
    const response = await app.request(`${HASHED_ASSETS_PATH}..%2F..%2Fsecret.txt`);

    expect(response.status).toBe(404);
  });

  test("sends the strict content security policy with the index page", async () => {
    const response = await app.request("/");

    expect(response.headers.get("content-security-policy")).toStartWith("default-src 'self';");
  });
});

describe("web client without a build", () => {
  test("is not served, and every other path stays unknown", async () => {
    const empty = createOfflineApp({ webClientDir: temporaryFolder("web-client-empty") });
    const response = await empty.request("/groups");

    expect(response.status).toBe(404);
    expect(await errorCode(response)).toBe("not_found");
  });
});
