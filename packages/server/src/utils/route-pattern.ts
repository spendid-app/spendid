import type { Context } from "hono";
import { matchedRoutes } from "hono/route";
import { METHOD_NAME_ALL } from "hono/router";

/**
 * Reads the pattern of the route that answers a request, such as `/v1/invitations/:token`.
 *
 * Logs name a request by this pattern, never by its path, which may hold an invitation token.
 *
 * Every middleware is registered for all methods, so the route that answers is the first one registered for the method
 * of the request: a catch-all route registered after the others, such as that of the web client, never hides the route
 * of the API before it. A request that matches no such route gets the pattern of its last middleware.
 *
 * @returns The pattern of the route that answers the request, or of its last middleware.
 */
export function matchedRoutePattern(c: Context): string {
  const routes = matchedRoutes(c);
  const answering = routes.find((route) => route.method !== METHOD_NAME_ALL) ?? routes.at(-1);

  return answering?.path ?? "";
}
