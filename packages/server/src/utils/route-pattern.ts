import type { Context } from "hono";
import { routePath } from "hono/route";

const LAST_MATCHED_ROUTE = -1;

/**
 * Reads the pattern of the route that matched a request, such as `/v1/invitations/:token`.
 *
 * Logs name a request by this pattern, never by its path, which may hold an invitation token.
 *
 * @returns The pattern of the last route that matched.
 */
export function matchedRoutePattern(c: Context): string {
  return routePath(c, LAST_MATCHED_ROUTE);
}
