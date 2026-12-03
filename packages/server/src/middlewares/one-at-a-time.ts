import type { MiddlewareHandler } from "hono";
import { createMiddleware } from "hono/factory";
import { rateLimitedException } from "../utils/rate-limiter";

/**
 * Seconds that a client waits before it sends an import of a group again while another one runs.
 *
 * An import of the largest group of the default limits takes about a minute on PostgreSQL.
 */
export const IMPORT_BUSY_RETRY_SECONDS = 60;

/**
 * Lets one request at a time through the rest of a route, once its body is read, and refuses the others meanwhile.
 *
 * It suits a route that holds far more memory than its body while it runs, such as the import of a group, so that two
 * requests from different accounts never run at once. A request is only let through or refused once its body is read,
 * so that a client that sends its body slowly keeps no other request out. It runs behind the body limits, which bound
 * what it reads, and keeps its state in the memory of the process.
 *
 * @param retryAfterSeconds - Delay sent in `retry-after` to a request refused while another one runs.
 * @returns The middleware, for one route, which answers 429 `rate_limited` while another request runs it.
 */
export function oneAtATime(retryAfterSeconds: number): MiddlewareHandler {
  let running = false;

  return createMiddleware(async function runAlone(c, next): Promise<void> {
    await c.req.arrayBuffer();

    if (running) {
      throw rateLimitedException(retryAfterSeconds);
    }

    running = true;

    try {
      await next();
    } finally {
      running = false;
    }
  });
}
