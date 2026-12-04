import type { MiddlewareHandler } from "hono";
import { routePath } from "hono/route";
import { MS_PER_SECOND } from "../utils/time";
import type { RequestMetrics } from "../utils/request-metrics";

const LAST_MATCHED_ROUTE = -1;

/**
 * Counts each request once it is answered: method, route pattern, status and duration.
 *
 * Like the request log, it keeps the pattern of the matched route (`/v1/invitations/:token`), never the path of the
 * request, which may hold a token or an identifier.
 *
 * @param metrics - Counters the requests are added to.
 */
export function recordRequestMetrics(metrics: RequestMetrics): MiddlewareHandler {
  return async function recordRequest(c, next): Promise<void> {
    const startedAt = performance.now();

    await next();

    metrics.record({
      method: c.req.method,
      route: routePath(c, LAST_MATCHED_ROUTE),
      status: c.res.status,
      durationSeconds: (performance.now() - startedAt) / MS_PER_SECOND,
    });
  };
}
