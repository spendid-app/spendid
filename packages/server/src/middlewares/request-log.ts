import type { MiddlewareHandler } from "hono";
import { routePath } from "hono/route";
import { createLogger } from "../utils/logger";

const log = createLogger("http");

const LAST_MATCHED_ROUTE = -1;

/**
 * Logs one debug line per request once it is answered: method, route, status and duration.
 *
 * The line carries the pattern of the matched route (`/v1/invitations/:token`), never the path of the request, which
 * may hold an invitation token; nor the query, headers or body.
 *
 * @param c - Context of the request.
 * @param next - Runs the rest of the handlers.
 */
export const logRequests: MiddlewareHandler = async function logRequests(c, next): Promise<void> {
  const startedAt = performance.now();

  await next();

  log.debug("A request was answered.", {
    method: c.req.method,
    route: routePath(c, LAST_MATCHED_ROUTE),
    status: c.res.status,
    durationMs: Math.round(performance.now() - startedAt),
  });
};
