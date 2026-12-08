import { API_TAGS } from "../utils/openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";
import type { GroupEnv } from "../middlewares/membership";
import { groupParamsSchema } from "../models/groups";
import { participantListSchema } from "../models/participants";
import { readGroupParticipants } from "../services/participants";
import { createRouter } from "../utils/router";
import { defineRoute } from "./route-policy";
import type { GroupsRouterDependencies } from "./groups";
import { groupDeletedResponse, groupNotFoundResponse, unauthenticatedResponse } from "./responses";

const listParticipantsRoute = defineRoute(
  { access: "member" },
  {
    method: "get",
    operationId: "listParticipants",
    path: "/groups/{groupId}/participants",
    summary: "List participants",
    description: "Participants of the group, archived ones included (writes go through mutations).",
    tags: [API_TAGS.groupData.name],
    request: { params: groupParamsSchema },
    responses: {
      200: {
        description: "Participants in the order of their names.",
        content: { "application/json": { schema: participantListSchema } },
      },
      401: unauthenticatedResponse,
      404: groupNotFoundResponse,
      410: groupDeletedResponse,
    },
  },
);

/**
 * Creates the read route of the participants of a group; they are written through the mutations of the group.
 *
 * @param dependencies - Database of the server.
 * @returns The router, to mount on the versioned API behind the session and membership checks.
 */
export function createParticipantsRouter(dependencies: GroupsRouterDependencies): OpenAPIHono<GroupEnv> {
  const { db } = dependencies;

  return createRouter<GroupEnv>().openapi(listParticipantsRoute, async function handleListParticipants(c) {
    return c.json(await readGroupParticipants(db, c.var.membership.group.id), 200);
  });
}
