import { OpenAPIHono } from "@hono/zod-openapi";
import { handleValidation } from "../middlewares/errors";

/**
 * Creates an OpenAPI router whose validation errors are answered with the shared error body.
 *
 * Every router of the server is created here: a router built with `new OpenAPIHono()` would answer validation
 * errors with the raw shape of zod.
 *
 * @returns An empty router.
 */
export function createRouter(): OpenAPIHono {
  return new OpenAPIHono({ defaultHook: handleValidation });
}
