import type { MiddlewareHandler } from "hono";
import { createMiddleware } from "hono/factory";
import { ApiError } from "../utils/errors";
import { countJsonValues } from "../utils/json-values";
import type { AccountEnv } from "./session";

/**
 * Limits the number of values of the JSON body of a route, before the body is parsed.
 *
 * A route with a large body limit installs it in front of its validation. The text it reads is kept by the request,
 * which parses the same one.
 *
 * @param max - Largest number of values, as {@link countJsonValues} counts them.
 * @returns The middleware, which refuses a body beyond the limit with 409 `limit_reached`.
 */
export function limitJsonValues(max: number): MiddlewareHandler<AccountEnv> {
  return createMiddleware<AccountEnv>(async function checkJsonValues(c, next): Promise<void> {
    if (countJsonValues(await c.req.text(), max + 1) > max) {
      throw new ApiError("limit_reached", `The body holds more than ${max} values, the most this instance accepts.`);
    }

    await next();
  });
}
