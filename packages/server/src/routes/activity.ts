import type { OpenAPIHono } from "@hono/zod-openapi";
import type { ClientEnv } from "../middlewares/client-version";
import type { GroupEnv } from "../middlewares/membership";
import { activityPageSchema, activityQuerySchema } from "../models/activity";
import { groupParamsSchema } from "../models/groups";
import { readActivity } from "../services/activity/activity";
import { API_TAGS } from "../utils/openapi";
import { createRouter } from "../utils/router";
import { defineRoute } from "./route-policy";
import type { GroupsRouterDependencies } from "./groups";
import { errorResponse } from "./responses";

const readActivityRoute = defineRoute(
  { access: "member", rate: "read-pages", versioned: true },
  {
    method: "get",
    operationId: "readActivity",
    path: "/groups/{groupId}/activity",
    summary: "Read the activity",
    description:
      "Entries of the log of the group, newest first, without the state of their entities. With expenseId, the entries " +
      "of that expense alone.",
    tags: [API_TAGS.synchronization.name],
    request: { params: groupParamsSchema, query: activityQuerySchema },
    responses: {
      200: {
        description:
          "A page of the activity before before, newest first, back to the creation of the group: each entry with its " +
          "summary, its actor and the participants it names, by name.",
        content: { "application/json": { schema: activityPageSchema } },
      },
      400: errorResponse("The query or the x-spendid-client header is malformed (code invalid_request)."),
    },
  },
);

/** Creates the route of the activity of a group, which a client shows without holding the group. */
export function createActivityRouter(
  dependencies: Pick<GroupsRouterDependencies, "db">,
): OpenAPIHono<GroupEnv & ClientEnv> {
  const { db } = dependencies;

  return createRouter<GroupEnv & ClientEnv>().openapi(readActivityRoute, async function handleReadActivity(c) {
    return c.json(await readActivity(db, c.var.membership, c.req.valid("query"), c.var.knownValues), 200);
  });
}
