import type { MiddlewareHandler } from "hono";
import { ApiError } from "../utils/errors";
import { matchesSecret } from "../utils/secret-comparison";

const BEARER_PREFIX = "Bearer ";

function bearerTokenOf(authorization: string | undefined): string | undefined {
  return authorization?.startsWith(BEARER_PREFIX) === true ? authorization.slice(BEARER_PREFIX.length) : undefined;
}

/**
 * Lets through only a request that carries the token of the metrics as a bearer token.
 *
 * The token is compared in a time that reveals nothing of it. A request without it, or with another one, gets 401
 * `unauthenticated`.
 *
 * @param token - Token of the metrics, `METRICS_TOKEN`.
 */
export function requireMetricsToken(token: string): MiddlewareHandler {
  return async function checkMetricsToken(c, next): Promise<void> {
    const given = bearerTokenOf(c.req.header("authorization"));

    if (given === undefined || !matchesSecret(given, token)) {
      c.header("www-authenticate", "Bearer");

      throw new ApiError("unauthenticated", "The metrics need their bearer token.");
    }

    await next();
  };
}
