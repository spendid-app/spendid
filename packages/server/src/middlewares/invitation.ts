import type { MiddlewareHandler } from "hono";
import { createMiddleware } from "hono/factory";
import type { Kysely } from "kysely";
import type { Database } from "../db/schema";
import type { Invitation } from "../models/invitations";
import { readInvitation } from "../services/groups/invitations";
import type { AccountEnv } from "./session";

/** Path, relative to the versioned API, of every route of one invitation link: its preview and its join. */
export const INVITATION_PATH = "/invitations/:token/*";

/** Hono environment of a route of an invitation link: the signed-in account and the invitation in `c.var.invitation`. */
export type InvitationEnv = {
  Variables: AccountEnv["Variables"] & {
    invitation: Invitation;
  };
};

/**
 * Lets through only a request on the current invitation link of a group that is not deleted, behind the session check.
 *
 * @param db - Database holding the groups and their invitation links.
 * @returns The middleware, which sets `c.var.invitation` and throws `not_found` for an unknown or revoked token.
 */
export function requireInvitation(db: Kysely<Database>): MiddlewareHandler<InvitationEnv, typeof INVITATION_PATH> {
  return createMiddleware<InvitationEnv, typeof INVITATION_PATH>(
    async function checkInvitation(c, next): Promise<void> {
      c.set("invitation", await readInvitation(db, c.req.param("token")));
      await next();
    },
  );
}
