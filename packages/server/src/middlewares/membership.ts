import type { MiddlewareHandler } from "hono";
import { createMiddleware } from "hono/factory";
import type { Kysely } from "kysely";
import type { Database } from "../db/schema";
import type { GroupMembership } from "../models/memberships";
import { assertOwner, readMembership } from "../services/groups/membership-access";
import type { RoutePolicyReader } from "../routes/route-policy";
import { groupIdOf } from "./route-access";
import type { RouteAccessReader } from "./route-access";
import type { AccountEnv } from "./session";

/** Path, relative to the versioned API, of the import of a group, which names no group. */
export const GROUP_IMPORT_PATH = "/groups/import";

/** Hono environment of a route of a group: the signed-in account and its membership in `c.var.membership`. */
export type GroupEnv = {
  Variables: AccountEnv["Variables"] & {
    membership: GroupMembership;
  };
};

/**
 * Lets through only a member of the group of the path on a route of a group, behind the session check.
 *
 * Any other route, the import of a group included, goes through without it.
 *
 * @param db - Database holding the groups and their memberships.
 * @param policyOf - Reads the policy of the route that a request matched, with its pattern.
 * @returns The middleware, which sets `c.var.membership` and throws `not_found` to a non-member or for an unknown
 *   group, and `group_deleted` to a former member of a deleted group.
 */
export function requireMembership(db: Kysely<Database>, policyOf: RoutePolicyReader): MiddlewareHandler<GroupEnv> {
  return createMiddleware<GroupEnv>(async function checkMembership(c, next): Promise<void> {
    const policy = policyOf(c);
    const groupId = policy === undefined ? undefined : groupIdOf(c, policy.pattern);

    if ((policy?.access === "member" || policy?.access === "owner") && groupId !== undefined) {
      c.set("membership", await readMembership(db, c.var.account.userId, groupId));
    }

    await next();
  });
}

/**
 * Lets through only the owner of the group on an owner-only route.
 *
 * It throws `forbidden` to a member without the `owner` role.
 *
 * It runs after the other checks of the application and before the validation of the request.
 *
 * @param accessOf - Reads the access that a request needs, from the policy of its route.
 * @returns The middleware, which needs the membership that {@link requireMembership} read.
 */
export function requireOwner(accessOf: RouteAccessReader): MiddlewareHandler<GroupEnv> {
  return createMiddleware<GroupEnv>(async function checkOwner(c, next): Promise<void> {
    if (accessOf(c) === "owner") {
      assertOwner(c.var.membership);
    }

    await next();
  });
}
