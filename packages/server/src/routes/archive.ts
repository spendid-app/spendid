import { API_TAGS } from "../utils/openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";
import type { GroupEnv } from "../middlewares/membership";
import { groupParamsSchema } from "../models/groups";
import { archiveGroup } from "../services/group-archive";
import { createRouter } from "../utils/router";
import { defineRoute } from "./route-policy";
import type { GroupsRouterDependencies } from "./groups";
import {
  foreignOriginResponse,
  groupDeletedResponse,
  groupNotFoundResponse,
  unauthenticatedResponse,
} from "./responses";

const archiveRoute = defineRoute(
  { access: "member" },
  {
    method: "put",
    operationId: "archiveGroup",
    path: "/groups/{groupId}/archive",
    summary: "Archive a group",
    description:
      "Archive the group for the current user only. The archive is personal: it is outside the group log, " +
      "so it changes no seq and other members see nothing.",
    tags: [API_TAGS.groups.name],
    request: { params: groupParamsSchema },
    responses: {
      204: { description: "Archived for the caller." },
      401: unauthenticatedResponse,
      403: foreignOriginResponse,
      404: groupNotFoundResponse,
      410: groupDeletedResponse,
    },
  },
);

const unarchiveRoute = defineRoute(
  { access: "member" },
  {
    method: "delete",
    operationId: "unarchiveGroup",
    path: "/groups/{groupId}/archive",
    summary: "Unarchive a group",
    description: "Unarchive the group for the current user only (personal, outside the group log).",
    tags: [API_TAGS.groups.name],
    request: { params: groupParamsSchema },
    responses: {
      204: { description: "Unarchived for the caller." },
      401: unauthenticatedResponse,
      403: foreignOriginResponse,
      404: groupNotFoundResponse,
      410: groupDeletedResponse,
    },
  },
);

/**
 * Creates the routes of the personal archive of a group, which stays outside the group log.
 *
 * @param dependencies - Database and clock.
 * @returns The router, to mount on the versioned API behind the session and membership checks.
 */
export function createArchiveRouter(dependencies: GroupsRouterDependencies): OpenAPIHono<GroupEnv> {
  const { db } = dependencies;

  return createRouter<GroupEnv>()
    .openapi(archiveRoute, async function handleArchive(c) {
      await archiveGroup(db, c.var.membership, true);

      return c.body(null, 204);
    })
    .openapi(unarchiveRoute, async function handleUnarchive(c) {
      await archiveGroup(db, c.var.membership, false);

      return c.body(null, 204);
    });
}
