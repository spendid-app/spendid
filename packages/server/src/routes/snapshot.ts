import { API_TAGS } from "../utils/openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";
import type { ClientEnv } from "../middlewares/client-version";
import type { GroupEnv } from "../middlewares/membership";
import { groupParamsSchema } from "../models/groups";
import { snapshotPageSchema, snapshotQuerySchema } from "../models/snapshot";
import { readSnapshotPage } from "../services/snapshot";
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

const readSnapshotRoute = defineRoute(
  {
    access: "member",
    versioned: true,
  },
  {
    method: "get",
    operationId: "readSnapshot",
    path: "/groups/{groupId}/snapshot",
    summary: "Read the snapshot",
    description:
      "Full state of the group, paginated by cursor; the client catches up with /changes?since=<seq of the " +
      "first page>.",
    tags: [API_TAGS.synchronization.name],
    request: {
      params: groupParamsSchema,
      query: snapshotQuerySchema,
    },
    responses: {
      200: {
        description:
          "A page of the snapshot. seq and entryId are read with each page; the client keeps those of the first page. " +
          "media holds the photos of live expenses only.",
        content: { "application/json": { schema: snapshotPageSchema } },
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
 * Creates the route of the snapshot of a group, which a client loads first, or again when it must reset.
 *
 * @param dependencies - Database of the server.
 * @returns The router, to mount on the versioned API behind the session and membership checks.
 */
export function createSnapshotRouter(dependencies: GroupsRouterDependencies): OpenAPIHono<GroupEnv & ClientEnv> {
  const { db } = dependencies;

  return createRouter<GroupEnv & ClientEnv>().openapi(readSnapshotRoute, async function handleReadSnapshot(c) {
    return c.json(await readSnapshotPage(db, c.var.membership, c.req.valid("query"), c.var.knownValues), 200);
  });
}
