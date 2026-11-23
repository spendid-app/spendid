import type { OpenAPIHono } from "@hono/zod-openapi";
import { handleError, handleNotFound } from "./middlewares/errors";
import { errorBodySchema } from "./models/error";
import { healthRouter } from "./routes/health";
import { API_PREFIX, API_TITLE, API_VERSION, OPENAPI_DOC_PATH, OPENAPI_VERSION } from "./utils/openapi";
import { createRouter } from "./utils/router";

/**
 * Builds the versioned API. Its routes are the only ones written in the OpenAPI document.
 *
 * @returns The `/v1` application.
 */
function createApi(): OpenAPIHono {
  const api = createRouter();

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
 * @returns The Hono application, ready to be served or called through `app.request`.
 */
export function createApp(): OpenAPIHono {
  const app = createRouter();

  app.route("/", healthRouter);
  app.route(API_PREFIX, createApi());
  app.notFound(handleNotFound);
  app.onError(handleError);

  return app;
}
