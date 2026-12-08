import { AVATAR_MAX_BYTES, MAX_MUTATION_BATCH_BYTES } from "@spendid/shared";
import type { ServerLimits } from "@spendid/shared";
import { AUTH_PREFIX } from "./auth/auth";
import { DEFAULT_BODY_LIMIT_BYTES } from "./middlewares/body-limit";
import type { BodyLimitRule } from "./middlewares/body-limit";
import { GROUP_IMPORT_PATH } from "./middlewares/membership";
import { maxGroupImportBytes } from "./models/group-import-size";
import { ATTACHMENT_UPLOAD_PATH } from "./routes/attachments";
import { AVATAR_PATH } from "./routes/avatar";
import { MUTATIONS_PATH } from "./routes/mutations";
import type { RouteBodyLimit } from "./routes/route-policy";
import { API_PREFIX } from "./utils/openapi";

/** Largest body of an authentication request, far above any sign-up or sign-in. */
const AUTH_BODY_LIMIT_BYTES = 64 * 1024;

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
 * Lists the routes whose body limit is not the default one, for the limits of an instance.
 *
 * Authentication lowers it; a batch of the outbox, the import of a group and the uploads of photos set their own,
 * the import's and the uploads' above the default.
 *
 * @param limits - Limits of the instance, on which the largest import of a group and the largest photo depend.
 * @returns The rules, with paths from the root of the application.
 */
export function bodyLimitRules(limits: ServerLimits): readonly BodyLimitRule[] {
  return [
    {
      method: "POST",
      path: `${AUTH_PREFIX}/*`,
      maxBytes: AUTH_BODY_LIMIT_BYTES,
    },
    {
      method: "POST",
      path: `${API_PREFIX}${MUTATIONS_PATH}`,
      maxBytes: routeBodyLimitBytes("mutation-batch", limits),
    },
    {
      method: "POST",
      path: `${API_PREFIX}${GROUP_IMPORT_PATH}`,
      maxBytes: routeBodyLimitBytes("group-import", limits),
    },
    {
      method: "POST",
      path: `${API_PREFIX}${ATTACHMENT_UPLOAD_PATH}`,
      maxBytes: routeBodyLimitBytes("attachment-upload", limits),
    },
    {
      method: "PUT",
      path: `${API_PREFIX}${AVATAR_PATH}`,
      maxBytes: routeBodyLimitBytes("avatar-upload", limits),
    },
  ];
}

/**
 * Gives the largest body that a route of the server accepts, for the limits of an instance.
 *
 * @param limits - Limits of the instance.
 * @returns The largest of the default limit and of the limits of {@link bodyLimitRules}, in bytes.
 */
export function largestBodyLimit(limits: ServerLimits): number {
  return Math.max(DEFAULT_BODY_LIMIT_BYTES, ...bodyLimitRules(limits).map(({ maxBytes }) => maxBytes));
}
