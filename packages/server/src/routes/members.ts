import { createRoute } from "@hono/zod-openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { requireOwner } from "../middlewares/membership";
import type { GroupEnv } from "../middlewares/membership";
import { groupParamsSchema } from "../models/groups";
import { memberParamsSchema, ownershipTransferSchema } from "../models/members";
import { archiveGroup, leaveGroup, removeMember, transferOwnership } from "../services/memberships";
import { createRouter } from "../utils/router";
import type { GroupsRouterDependencies } from "./groups";
import {
  errorResponse,
  foreignOriginResponse,
  groupDeletedResponse,
  groupNotFoundResponse,
  ownerOnlyResponse,
  unauthenticatedResponse,
} from "./responses";

const memberNotFoundResponse = errorResponse(
  "Unknown group, the caller is not a member of it, or the account named is not a member of it (code not_found).",
);

const leaveRoute = createRoute({
  method: "post",
  path: "/groups/{groupId}/leave",
  summary: "Leave the group (the owner must transfer ownership first, unless they are the last member)",
  request: { params: groupParamsSchema },
  responses: {
    204: { description: "Left; the participant stays in the group, linked to no account." },
    401: unauthenticatedResponse,
    403: foreignOriginResponse,
    404: groupNotFoundResponse,
    409: errorResponse(
      "The owner cannot leave while other members remain; ownership must pass first (code " +
        "ownership_transfer_required).",
    ),
    410: groupDeletedResponse,
  },
});

const transferOwnershipRoute = createRoute({
  method: "post",
  path: "/groups/{groupId}/transfer-ownership",
  summary: "Transfer ownership to another member (owner only)",
  middleware: [requireOwner],
  request: {
    params: groupParamsSchema,
    body: {
      required: true,
      content: { "application/json": { schema: ownershipTransferSchema } },
    },
  },
  responses: {
    204: { description: "Transferred; the former owner stays as a member." },
    400: errorResponse("The body is invalid, or names the owner itself (code invalid_request)."),
    401: unauthenticatedResponse,
    403: ownerOnlyResponse,
    404: memberNotFoundResponse,
    410: groupDeletedResponse,
  },
});

const removeMemberRoute = createRoute({
  method: "delete",
  path: "/groups/{groupId}/members/{userId}",
  summary: "Remove an account from the group (owner only; its participant stays, unlinked)",
  middleware: [requireOwner],
  request: { params: memberParamsSchema },
  responses: {
    204: { description: "Removed; the account gets 404 on the group from then on." },
    400: errorResponse("The account named is the owner itself, who leaves instead (code invalid_request)."),
    401: unauthenticatedResponse,
    403: ownerOnlyResponse,
    404: memberNotFoundResponse,
    410: groupDeletedResponse,
  },
});

const archiveRoute = createRoute({
  method: "put",
  path: "/groups/{groupId}/archive",
  summary:
    "Archive the group for the current user only. The archive is personal: it is outside the group log, so it " +
    "changes no seq and other members see nothing.",
  request: { params: groupParamsSchema },
  responses: {
    204: { description: "Archived for the caller." },
    401: unauthenticatedResponse,
    403: foreignOriginResponse,
    404: groupNotFoundResponse,
    410: groupDeletedResponse,
  },
});

const unarchiveRoute = createRoute({
  method: "delete",
  path: "/groups/{groupId}/archive",
  summary: "Unarchive the group for the current user only (personal, outside the group log)",
  request: { params: groupParamsSchema },
  responses: {
    204: { description: "Unarchived for the caller." },
    401: unauthenticatedResponse,
    403: foreignOriginResponse,
    404: groupNotFoundResponse,
    410: groupDeletedResponse,
  },
});

/**
 * Creates the routes of the members of a group: leave, transfer, removal and the personal archive.
 *
 * They are online only, outside the mutations of the group. Each writes its rows of the group log, except the
 * archive, which stays outside it.
 *
 * @param dependencies - Database and clock.
 * @returns The router, to mount on the versioned API behind the session and membership checks.
 */
export function createMembersRouter(dependencies: GroupsRouterDependencies): OpenAPIHono<GroupEnv> {
  const { db, now } = dependencies;

  return createRouter<GroupEnv>()
    .openapi(leaveRoute, async function handleLeave(c) {
      await leaveGroup(db, c.var.membership, now());

      return c.body(null, 204);
    })
    .openapi(transferOwnershipRoute, async function handleTransferOwnership(c) {
      await transferOwnership(db, c.var.membership, c.req.valid("json").userId, now());

      return c.body(null, 204);
    })
    .openapi(removeMemberRoute, async function handleRemoveMember(c) {
      await removeMember(db, c.var.membership, c.req.valid("param").userId, now());

      return c.body(null, 204);
    })
    .openapi(archiveRoute, async function handleArchive(c) {
      await archiveGroup(db, c.var.membership, true);

      return c.body(null, 204);
    })
    .openapi(unarchiveRoute, async function handleUnarchive(c) {
      await archiveGroup(db, c.var.membership, false);

      return c.body(null, 204);
    });
}
