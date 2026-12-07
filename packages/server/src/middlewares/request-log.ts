import type { MiddlewareHandler } from "hono";
import { createLogger } from "../utils/logger";
import { matchedRoutePattern } from "../utils/route-pattern";

const log = createLogger("http");

/**
 * Logs one debug line per request once it is answered: method, route, status and duration.
 *
 * The line carries the pattern of the matched route (`/v1/invitations/:token`), never the path of the request, which
 * may hold an invitation token; nor the query, headers or body.
 */
export const logRequests: MiddlewareHandler = async function logRequests(c, next): Promise<void> {
  const startedAt = performance.now();

  await next();

  log.debug("A request was answered.", {
    method: c.req.method,
    route: matchedRoutePattern(c),
    status: c.res.status,
    durationMs: Math.round(performance.now() - startedAt),
  });
};
