import type { MiddlewareHandler } from "hono";
import { createMiddleware } from "hono/factory";
import type { Kysely } from "kysely";
import type { Database } from "../db/schema";
import type { GroupMembership } from "../models/memberships";
import { assertOwner, readMembership } from "../services/membership-access";
import type { AccountEnv } from "./session";

/**
 * Path, relative to the versioned API, of every route of one group, the group itself included.
 *
 * A route with a fixed segment in place of the group, such as `/groups/import`, matches it too.
 */
export const GROUP_PATH = "/groups/:groupId/*";

/** Segment that takes the place of a group in the path of the import of a group. */
const GROUP_IMPORT_SEGMENT = "import";

/** Path, relative to the versioned API, of the import of a group: it matches {@link GROUP_PATH} but names no group. */
export const GROUP_IMPORT_PATH = `/groups/${GROUP_IMPORT_SEGMENT}`;

/** Hono environment of a route of a group: the signed-in account and its membership in `c.var.membership`. */
export type GroupEnv = {
  Variables: AccountEnv["Variables"] & {
    membership: GroupMembership;
  };
};

/**
 * Lets through only a member of the group of the path, behind the session check.
 *
 * The import of a group, `POST` {@link GROUP_IMPORT_PATH}, names no group and goes through without it.
 *
 * @param db - Database holding the groups and their memberships.
 * @returns The middleware, which sets `c.var.membership` and throws `not_found` to a non-member or for an unknown
 *   group, and `group_deleted` to a former member of a deleted group.
 */
export function requireMembership(db: Kysely<Database>): MiddlewareHandler<GroupEnv, typeof GROUP_PATH> {
  return createMiddleware<GroupEnv, typeof GROUP_PATH>(async function checkMembership(c, next): Promise<void> {
    const groupId = c.req.param("groupId");

    if (c.req.method === "POST" && groupId === GROUP_IMPORT_SEGMENT && c.req.path.endsWith(GROUP_IMPORT_PATH)) {
      await next();

      return;
    }

    c.set("membership", await readMembership(db, c.var.account.userId, groupId));
    await next();
  });
}

/**
 * Lets through only the owner of the group, and throws `forbidden` to a member without the `owner` role.
 *
 * An owner-only route declares it as its middleware in `createRoute`, so that it runs before the validation of the
 * request.
 */
export const requireOwner: MiddlewareHandler<GroupEnv> = createMiddleware<GroupEnv>(
  async function checkOwner(c, next): Promise<void> {
    assertOwner(c.var.membership);
    await next();
  },
);
