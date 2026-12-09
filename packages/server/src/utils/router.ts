import { OpenAPIHono } from "@hono/zod-openapi";
import type { OpenAPIHonoOptions } from "@hono/zod-openapi";
import type { Env } from "hono";
import { handleValidation } from "../middlewares/errors";

/** Creates an OpenAPI router whose validation errors are answered with the shared error body. */
export function createRouter<RouterEnv extends Env = Env>(
  validationHook: OpenAPIHonoOptions<RouterEnv>["defaultHook"] = handleValidation,
): OpenAPIHono<RouterEnv> {
  return new OpenAPIHono<RouterEnv>({ defaultHook: validationHook });
}
