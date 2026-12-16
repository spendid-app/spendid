import type { OpenAPIHono } from "@hono/zod-openapi";
import type { Context } from "hono";
import { tryDecodeURIComponent } from "hono/utils/url";
import { listRoutePolicies } from "../routes/route-policy";
import type { RouteAccess, RoutePolicyReader } from "../routes/route-policy";
import { API_PREFIX } from "../utils/openapi";

/** Name, in the path of a route, of the parameter that holds the identifier of a group. */
const GROUP_PARAMETER = ":groupId";

/** Gives the access that a request needs: that of its route, `undefined` when it needs no session. */
export type RouteAccessReader = (c: Context) => RouteAccess | undefined;

function firstSegmentOf(path: string): string | undefined {
  return path.split("/")[1];
}

/**
 * Reads the access that each request needs, from the policy of the route it matched.
 *
 * A request that matched no route, on an unknown path or with a method its path does not declare, needs the session of
 * every path that starts like a route of the signed-in accounts: it gets 401 without a session, as the existing routes
 * do, and 404 with one. A path that starts like no such route is served as public.
 *
 * The routes are listed at the first request, so that those mounted after the application is built count too.
 *
 * @param app - Application whose routes are listed.
 * @param policyOf - Reads the policy of the route that a request matched.
 */
export function readRouteAccess(app: OpenAPIHono, policyOf: RoutePolicyReader): RouteAccessReader {
  let reader: RouteAccessReader | undefined;

  function build(): RouteAccessReader {
    const accountSegments = new Set(
      listRoutePolicies(app)
        .filter(({ policy }) => policy.access !== "public")
        .map(({ path }) => firstSegmentOf(path.slice(API_PREFIX.length))),
    );

    return function accessOf(c: Context): RouteAccess | undefined {
      const policy = policyOf(c);

      if (policy !== undefined) {
        return policy.access === "public" ? undefined : policy.access;
      }

      return accountSegments.has(firstSegmentOf(c.req.path.slice(API_PREFIX.length))) ? "account" : undefined;
    };
  }

  return function accessOfRequest(c: Context): RouteAccess | undefined {
    reader ??= build();

    return reader(c);
  };
}

/**
 * Reads the group that a request on a route of a group names.
 *
 * A middleware installed on every path has no parameter of its own: the group is the segment of the path that sits
 * where the pattern of its route has its `:groupId`.
 *
 * @param pattern - Pattern of the route that the request matched, such as `/v1/groups/:groupId`.
 * @returns The identifier of the group, `undefined` for a route that names none.
 */
export function groupIdOf(c: Context, pattern: string): string | undefined {
  const index = pattern.split("/").indexOf(GROUP_PARAMETER);
  const segment = c.req.path.split("/")[index];

  return index < 0 || segment === undefined ? undefined : tryDecodeURIComponent(segment);
}
