import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { OpenAPIHono } from "@hono/zod-openapi";
import type { Context, MiddlewareHandler } from "hono";
import { serveStatic } from "@hono/bun";
import { AUTH_PREFIX } from "../auth/paths";
import { createLogger } from "../utils/logger";
import { API_PREFIX } from "../utils/openapi";
import { HEALTH_PATH } from "./health";
import { READY_PATH } from "./readiness";

const log = createLogger("init");

/** Build of the web client in the repository and in the image, written there by `vite build`. */
export const WEB_CLIENT_DIR = fileURLToPath(new URL("../../../web/dist", import.meta.url));

/** Page that every client route loads, the router of the web client picking the screen. */
export const WEB_CLIENT_INDEX = "index.html";

/** Folder of the build whose file names hold a hash of their content, so that a new content gets a new name. */
export const HASHED_ASSETS_PATH = "/assets/";

/** Cache of a hashed asset: its content never changes under its name. */
export const HASHED_ASSET_CACHE_CONTROL = "public, max-age=31536000, immutable";

/** Cache of the other files, the index page first: checked again at each load, so that a release reaches the users. */
export const REVALIDATED_CACHE_CONTROL = "no-cache";

/** Paths of the server itself, which the web client never shadows, even with its index page. */
const SERVER_PREFIXES: readonly string[] = [API_PREFIX, AUTH_PREFIX, HEALTH_PATH, READY_PATH];

function isServerPath(path: string): boolean {
  return SERVER_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
}

/** A client route has no extension, unlike a file of the build: a missing file is answered 404, not the index page. */
function isClientRoute(path: string): boolean {
  const lastSegment = path.slice(path.lastIndexOf("/") + 1);

  return !lastSegment.includes(".");
}

/** Sets the cache of a file found, by the path requested: the index page of a client route is checked again too. */
function setCacheControl(_file: string, c: Context): void {
  c.header(
    "Cache-Control",
    c.req.path.startsWith(HASHED_ASSETS_PATH) ? HASHED_ASSET_CACHE_CONTROL : REVALIDATED_CACHE_CONTROL,
  );
}

/** Next step given to the static middleware, which then answers nothing when the file is missing. */
async function keepLooking(): Promise<void> {
  // The caller decides what a missing file falls back to.
}

function serveFiles(directory: string): MiddlewareHandler {
  const serveBuildFile = serveStatic({
    root: directory,
    onFound: setCacheControl,
  });
  const serveIndex = serveStatic({
    root: directory,
    path: WEB_CLIENT_INDEX,
    onFound: setCacheControl,
  });

  async function serveFileOrIndex(c: Context): Promise<Response | undefined> {
    const file = await serveBuildFile(c, keepLooking);

    if (file instanceof Response || !isClientRoute(c.req.path)) {
      return file instanceof Response ? file : undefined;
    }

    const index = await serveIndex(c, keepLooking);

    return index instanceof Response ? index : undefined;
  }

  return async function serveWebClientFile(c, next): Promise<Response | undefined> {
    const response = isServerPath(c.req.path) ? undefined : await serveFileOrIndex(c);

    if (response !== undefined) {
      return response;
    }

    await next();

    return undefined;
  };
}

/**
 * Serves the build of the web client under every path that the server does not answer itself.
 *
 * A file of the build is served as is, and any other path without an extension gets the index page, so that a client
 * route loads the application. The API, authentication, liveness and readiness paths never reach it: an unknown route
 * of the API keeps its error body. Nothing is served when the folder holds no build, as in development, where Vite
 * serves the client.
 *
 * @param app - Application whose own routes are already mounted.
 * @param directory - Folder of the build, holding its index page.
 */
export function serveWebClient(app: OpenAPIHono, directory: string): void {
  if (!existsSync(join(directory, WEB_CLIENT_INDEX))) {
    log.info("The web client is not served: its folder holds no build.", { directory });

    return;
  }

  app.get("*", serveFiles(directory));
  log.debug("The web client is served.", { directory });
}
