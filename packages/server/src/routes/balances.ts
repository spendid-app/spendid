import { API_TAGS } from "../utils/openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";
import type { GroupEnv } from "../middlewares/membership";
import { balancesSchema } from "../models/balances";
import { groupParamsSchema } from "../models/groups";
import { readGroupBalances } from "../services/balances";
import { createRouter } from "../utils/router";
import { defineRoute } from "./route-policy";
import type { GroupsRouterDependencies } from "./groups";
import { groupDeletedResponse, groupNotFoundResponse, unauthenticatedResponse } from "./responses";

const readBalancesRoute = defineRoute(
  { access: "member" },
  {
    method: "get",
    operationId: "getBalances",
    path: "/groups/{groupId}/balances",
    summary: "Get balances",
    description: "Balances and settlement plan computed by the server (source of truth).",
    tags: [API_TAGS.groupData.name],
    request: { params: groupParamsSchema },
    responses: {
      200: {
        description: "Balances of the participants of the live expenses, and the transfers that settle them.",
        content: { "application/json": { schema: balancesSchema } },
      },
      401: unauthenticatedResponse,
      404: groupNotFoundResponse,
      410: groupDeletedResponse,
    },
  },
);

/**
 * Creates the read route of the balances of a group and of their settlement plan.
 *
 * @param dependencies - Database of the server.
 * @returns The router, to mount on the versioned API behind the session and membership checks.
 */
export function createBalancesRouter(dependencies: GroupsRouterDependencies): OpenAPIHono<GroupEnv> {
  const { db } = dependencies;

  return createRouter<GroupEnv>().openapi(readBalancesRoute, async function handleReadBalances(c) {
    return c.json(await readGroupBalances(db, c.var.membership.group), 200);
  });
}
