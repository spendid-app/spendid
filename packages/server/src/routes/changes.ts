import { API_TAGS } from "../utils/openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";
import type { ClientEnv } from "../middlewares/client-version";
import type { GroupEnv } from "../middlewares/membership";
import { changesPageSchema, changesQuerySchema } from "../models/changes";
import { groupParamsSchema } from "../models/groups";
import { readChanges } from "../services/changes";
import { createRouter } from "../utils/router";
import { defineRoute } from "./route-policy";
import type { GroupsRouterDependencies } from "./groups";
import {
  clientTooOldResponse,
  errorResponse,
  groupDeletedResponse,
  groupNotFoundResponse,
  unauthenticatedResponse,
} from "./responses";

const readChangesRoute = defineRoute(
  {
    access: "member",
    versioned: true,
  },
  {
    method: "get",
    operationId: "readChanges",
    path: "/groups/{groupId}/changes",
    summary: "Read changes",
    description: "Changes of the group after a sequence number.",
    tags: [API_TAGS.synchronization.name],
    request: {
      params: groupParamsSchema,
      query: changesQuerySchema,
    },
    responses: {
      200: {
        description:
          "A page of the log after since, each entry with the current state of its entity or its tombstone; " +
          "resetRequired when the client must reload the snapshot. Deleting an expense writes no media entry: a client " +
          "that removes an expense also removes its photos.",
        content: { "application/json": { schema: changesPageSchema } },
      },
      400: errorResponse("The query or the x-spendid-client header is malformed (code invalid_request)."),
      401: unauthenticatedResponse,
      404: groupNotFoundResponse,
      410: groupDeletedResponse,
      426: clientTooOldResponse,
    },
  },
);

/**
 * Creates the route of the changes of a group, which a client catches up with after its last applied entry.
 *
 * @param dependencies - Database of the server.
 * @returns The router, to mount on the versioned API behind the session and membership checks.
 */
export function createChangesRouter(dependencies: GroupsRouterDependencies): OpenAPIHono<GroupEnv & ClientEnv> {
  const { db } = dependencies;

  return createRouter<GroupEnv & ClientEnv>().openapi(readChangesRoute, async function handleReadChanges(c) {
    return c.json(await readChanges(db, c.var.membership, c.req.valid("query"), c.var.knownValues), 200);
  });
}
