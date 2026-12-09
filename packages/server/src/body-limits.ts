import { AVATAR_MAX_BYTES, MAX_MUTATION_BATCH_BYTES } from "@spendid/shared";
import type { ServerLimits } from "@spendid/shared";
import type { Context } from "hono";
import { AUTH_PREFIX } from "./auth/paths";
import { DEFAULT_BODY_LIMIT_BYTES } from "./middlewares/body-limit";
import type { BodyLimitResolver } from "./middlewares/body-limit";
import { maxGroupImportBytes } from "./models/group-import-size";
import type { RouteBodyLimit, RoutePolicyReader } from "./routes/route-policy";

/** Largest body of an authentication request, far above any sign-up or sign-in. */
export const AUTH_BODY_LIMIT_BYTES = 64 * 1024;

/**
 * Bytes a multipart body may hold beyond its file: the boundaries and the headers of its part.
 *
 * The file itself is checked against its own limit once the body is read, so that a file of exactly the limit passes.
 */
const MULTIPART_OVERHEAD_BYTES = 16 * 1024;

function uploadBodyBytes(maxFileBytes: number): number {
  return maxFileBytes + MULTIPART_OVERHEAD_BYTES;
}

/** Size of each body limit that a route policy names, for the limits of an instance. */
const ROUTE_BODY_LIMITS: Readonly<Record<RouteBodyLimit, (limits: ServerLimits) => number>> = {
  "mutation-batch": () => MAX_MUTATION_BATCH_BYTES,
  "group-import": maxGroupImportBytes,
  "attachment-upload": (limits) => uploadBodyBytes(limits.photoBytes),
  "avatar-upload": () => uploadBodyBytes(AVATAR_MAX_BYTES),
};

/**
 * Gives the size of a body limit that a route policy names.
 *
 * @param bodyLimit - Body limit of the policy of a route.
 * @param limits - Limits of the instance, on which the largest import of a group and the largest photo depend.
 * @returns The largest body of the route, in bytes.
 */
export function routeBodyLimitBytes(bodyLimit: RouteBodyLimit, limits: ServerLimits): number {
  return ROUTE_BODY_LIMITS[bodyLimit](limits);
}

/**
 * Resolves the body limit of the route that a request matched, for the limits of an instance.
 *
 * The routes of the API declare theirs in their policy; authentication, which is not one of them, lowers it for every
 * request that signs in or up.
 *
 * @param limits - Limits of the instance, on which the largest import of a group and the largest photo depend.
 * @param policies - Gives the reader of the route policies, once the routes are mounted; `undefined` before.
 * @returns The resolver, which gives `undefined` to a request under the default limit.
 */
export function bodyLimitResolver(
  limits: ServerLimits,
  policies: () => RoutePolicyReader | undefined,
): BodyLimitResolver {
  return function bodyLimitOf(c: Context): number | undefined {
    if (c.req.method === "POST" && (c.req.path === AUTH_PREFIX || c.req.path.startsWith(`${AUTH_PREFIX}/`))) {
      return AUTH_BODY_LIMIT_BYTES;
    }

    const bodyLimit = policies()?.(c)?.bodyLimit;

    return bodyLimit === undefined ? undefined : routeBodyLimitBytes(bodyLimit, limits);
  };
}

/**
 * Gives the largest body that a route of the server accepts, for the limits of an instance.
 *
 * @param limits - Limits of the instance.
 * @returns The largest of the default limit and of the limits that route policies name, in bytes.
 */
export function largestBodyLimit(limits: ServerLimits): number {
  return Math.max(DEFAULT_BODY_LIMIT_BYTES, ...Object.values(ROUTE_BODY_LIMITS).map((bytesOf) => bytesOf(limits)));
}
