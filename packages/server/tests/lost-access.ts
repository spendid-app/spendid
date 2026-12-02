import type { OpenAPIHono } from "@hono/zod-openapi";
import { createAccountsApp } from "./accounts";
import type { TestDatabase } from "./db/databases";
import { actingAfter, selectOf } from "./db/interleaved";
import { deleteGroup, removeMember } from "./groups";

/** How an account can lose its access to a group, and what a route of the group then answers. */
export const ACCESS_LOSSES = [
  {
    loss: "removed from the group",
    status: 404,
    code: "not_found",
  },
  {
    loss: "of a deleted group",
    status: 410,
    code: "group_deleted",
  },
] as const;

/** How an account can lose its access to a group. */
export type AccessLoss = (typeof ACCESS_LOSSES)[number]["loss"];

/**
 * Builds an application on which an account loses its access right after the membership check of its next request.
 *
 * The check lets the request through, so that only a route that reads the membership again can refuse it.
 *
 * @param database - Database of the application.
 * @param groupId - Group the account is a member of.
 * @param userId - Account that loses its access.
 * @param loss - Whether it is removed from the group, or the group deleted.
 * @returns The application.
 */
export function appLosingAccess(
  database: TestDatabase,
  groupId: string,
  userId: string,
  loss: AccessLoss,
): OpenAPIHono {
  const db = actingAfter(database.db, selectOf("memberships"), async () => {
    await (loss === "of a deleted group"
      ? deleteGroup(database.db, groupId)
      : removeMember(database.db, groupId, userId));
  });

  return createAccountsApp(
    {
      ...database,
      db,
    },
    { rateLimits: {} },
  );
}
