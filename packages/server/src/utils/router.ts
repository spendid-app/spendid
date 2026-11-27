import { OpenAPIHono } from "@hono/zod-openapi";
import type { Env } from "hono";
import { handleValidation } from "../middlewares/errors";

/**
 * Creates an OpenAPI router whose validation errors are answered with the shared error body.
 *
 * Every router of the server is created here: a router built with `new OpenAPIHono()` would answer validation
 * errors with the raw shape of zod.
 *
 * @typeParam RouterEnv - Variables the middlewares in front of the router set, such as the signed-in account.
 * @returns An empty router.
 */
export function createRouter<RouterEnv extends Env = Env>(): OpenAPIHono<RouterEnv> {
  return new OpenAPIHono<RouterEnv>({ defaultHook: handleValidation });
}
