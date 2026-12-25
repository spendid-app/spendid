import type { MiddlewareHandler } from "hono";
import { createMiddleware } from "hono/factory";
import { ApiError } from "../utils/errors";

/** Methods that only read, which a cross-site request cannot use to change anything. */
const SAFE_METHODS: ReadonlySet<string> = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Refuses a write sent from an origin that is not allowed, so that another site cannot act with the session cookie.
 *
 * A browser sends `Origin` with every write. A write without it passes only when it carries no cookie, as the mobile
 * app and API tools send it with a bearer token.
 *
 * @param allowedOrigins - Origins of the instance and of its web clients, such as `https://spendid.example.com`.
 * @returns The middleware, which throws `origin_not_allowed` for a refused write.
 */
export function rejectForeignOrigins(allowedOrigins: readonly string[]): MiddlewareHandler {
  const allowed: ReadonlySet<string> = new Set(allowedOrigins);

  return createMiddleware(async function checkOrigin(c, next): Promise<void> {
    if (!SAFE_METHODS.has(c.req.method)) {
      const origin = c.req.header("origin");
      const refused = origin === undefined ? c.req.header("cookie") !== undefined : !allowed.has(origin);

      if (refused) {
        throw new ApiError("origin_not_allowed", "Writes are only accepted from the origins of this instance.");
      }
    }

    await next();
  });
}
