import { OpenAPIHono } from "@hono/zod-openapi";
import { healthRouter } from "./routes/health";
import { API_PREFIX, API_TITLE, API_VERSION, OPENAPI_DOC_PATH, OPENAPI_VERSION } from "./utils/openapi";

/**
 * Builds the versioned API. Its routes are the only ones written in the OpenAPI document.
 *
 * @returns The `/v1` application.
 */
function createApi(): OpenAPIHono {
  const api = new OpenAPIHono();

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
 * Builds the whole HTTP application: liveness route and versioned API.
 *
 * @returns The Hono application, ready to be served or called through `app.request`.
 */
export function createApp(): OpenAPIHono {
  const app = new OpenAPIHono();

  app.route("/", healthRouter);
  app.route(API_PREFIX, createApi());

  return app;
}
