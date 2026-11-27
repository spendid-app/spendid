import type { OpenAPIHono } from "@hono/zod-openapi";
import { VERSIONED_CLIENT_PATHS, requireClientVersion } from "./middlewares/client-version";
import { handleError, handleNotFound } from "./middlewares/errors";
import { logRequests } from "./middlewares/request-log";
import { errorBodySchema } from "./models/error";
import { healthRouter } from "./routes/health";
import { API_PREFIX, API_TITLE, API_VERSION, OPENAPI_DOC_PATH, OPENAPI_VERSION } from "./utils/openapi";
import { createLogger } from "./utils/logger";
import { createRouter } from "./utils/router";

const log = createLogger("init");

/** Settings of the application, read from the environment variables. */
export type AppConfig = {
  /** Oldest client version the synchronization routes accept; every version when undefined. */
  readonly minClientVersion?: string | undefined;
};

/** Only the routes of the versioned API are written in the OpenAPI document. */
function createApi(config: AppConfig): OpenAPIHono {
  const api = createRouter();
  const checkClientVersion = requireClientVersion(config.minClientVersion);

  for (const path of VERSIONED_CLIENT_PATHS) {
    api.use(path, checkClientVersion);
  }

  api.openAPIRegistry.register("ErrorBody", errorBodySchema);
  api.doc31(OPENAPI_DOC_PATH, {
    openapi: OPENAPI_VERSION,
    info: {
      title: API_TITLE,
      version: API_VERSION,
    },
  });

  return api;
}

/**
 * Builds the whole HTTP application: liveness route, versioned API and the handlers of unknown routes and errors.
 *
 * Unknown routes, validation errors and thrown errors are all answered with the error body.
 *
 * @param config - Settings of the application; none by default.
 * @returns The Hono application, ready to be served or called through `app.request`.
 */
export function createApp(config: AppConfig = {}): OpenAPIHono {
  const app = createRouter();

  app.use("*", logRequests);
  app.route("/", healthRouter);
  app.route(API_PREFIX, createApi(config));
  app.notFound(handleNotFound);
  app.onError(handleError);
  log.debug("The application is built.", {
    apiPrefix: API_PREFIX,
    minClientVersion: config.minClientVersion ?? null,
  });

  return app;
}
