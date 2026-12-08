import { API_TAGS } from "../utils/openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";
import type { GroupEnv } from "../middlewares/membership";
import { groupParamsSchema } from "../models/groups";
import { categoryListSchema } from "../models/categories";
import { readGroupCategories } from "../services/categories";
import { createRouter } from "../utils/router";
import { defineRoute } from "./route-policy";
import type { GroupsRouterDependencies } from "./groups";
import { groupDeletedResponse, groupNotFoundResponse, unauthenticatedResponse } from "./responses";

const listCategoriesRoute = defineRoute(
  { access: "member" },
  {
    method: "get",
    operationId: "listCategories",
    path: "/groups/{groupId}/categories",
    summary: "List categories",
    description: "Categories of the group (writes go through mutations).",
    tags: [API_TAGS.groupData.name],
    request: { params: groupParamsSchema },
    responses: {
      200: {
        description: "Categories in the order of their positions.",
        content: { "application/json": { schema: categoryListSchema } },
      },
      401: unauthenticatedResponse,
      404: groupNotFoundResponse,
      410: groupDeletedResponse,
    },
  },
);

/**
 * Creates the read route of the categories of a group; they are written through the mutations of the group.
 *
 * @param dependencies - Database of the server.
 * @returns The router, to mount on the versioned API behind the session and membership checks.
 */
export function createCategoriesRouter(dependencies: GroupsRouterDependencies): OpenAPIHono<GroupEnv> {
  const { db } = dependencies;

  return createRouter<GroupEnv>().openapi(listCategoriesRoute, async function handleListCategories(c) {
    return c.json(await readGroupCategories(db, c.var.membership.group.id), 200);
  });
}
