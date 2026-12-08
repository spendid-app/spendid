import type { OpenAPIHono } from "@hono/zod-openapi";
import type { Kysely } from "kysely";
import type { Database } from "../db/schema";
import type { ClientEnv } from "../middlewares/client-version";
import type { AccountEnv } from "../middlewares/session";
import { recentActivityPageSchema, recentActivityQuerySchema } from "../models/recent-activity";
import { readRecentActivity } from "../services/recent-activity";
import { API_TAGS } from "../utils/openapi";
import { createRouter } from "../utils/router";
import { defineRoute } from "./route-policy";
import { clientTooOldResponse, errorResponse, unauthenticatedResponse } from "./responses";

/** Dependencies of the route of the recent activity. */
export type RecentActivityRouterDependencies = {
  readonly db: Kysely<Database>;
};

const readRecentActivityRoute = defineRoute(
  {
    access: "account",
    versioned: true,
  },
  {
    method: "get",
    operationId: "readRecentActivity",
    path: "/users/me/activity",
    summary: "Read the recent activity",
    description:
      "Entries of the logs of the groups of the account, newest first, each with its group, without the state of " +
      "their entities. Archived and deleted groups, and groups the account left, are left out.",
    tags: [API_TAGS.synchronization.name],
    request: { query: recentActivityQuerySchema },
    responses: {
      200: {
        description:
          "A page of the recent activity before before, newest first: each entry of the activity of its group, with " +
          "the identifier and title of the group.",
        content: { "application/json": { schema: recentActivityPageSchema } },
      },
      400: errorResponse("The query or the x-spendid-client header is malformed (code invalid_request)."),
      401: unauthenticatedResponse,
      426: clientTooOldResponse,
    },
  },
);

/**
 * Creates the route of the recent activity of the groups of an account, which the overview of a client shows.
 *
 * @param dependencies - Database of the server.
 * @returns The router, to mount on the versioned API behind the session check.
 */
export function createRecentActivityRouter(
  dependencies: RecentActivityRouterDependencies,
): OpenAPIHono<AccountEnv & ClientEnv> {
  const { db } = dependencies;

  return createRouter<AccountEnv & ClientEnv>().openapi(
    readRecentActivityRoute,
    async function handleReadRecentActivity(c) {
      return c.json(await readRecentActivity(db, c.var.account.userId, c.req.valid("query"), c.var.knownValues), 200);
    },
  );
}
