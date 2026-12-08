import { API_TAGS } from "../utils/openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { requireOwner } from "../middlewares/membership";
import type { GroupEnv } from "../middlewares/membership";
import { groupParamsSchema } from "../models/groups";
import { memberParamsSchema, ownershipTransferSchema } from "../models/members";
import { leaveGroup, removeMember, transferOwnership } from "../services/members";
import { createRouter } from "../utils/router";
import { defineRoute } from "./route-policy";
import type { GroupsRouterDependencies } from "./groups";
import {
  errorResponse,
  foreignOriginResponse,
  groupDeletedResponse,
  groupNotFoundResponse,
  memberNotFoundResponse,
  ownerOnlyResponse,
  payloadTooLargeResponse,
  unauthenticatedResponse,
} from "./responses";

const leaveRoute = defineRoute(
  { access: "member" },
  {
    method: "post",
    operationId: "leaveGroup",
    path: "/groups/{groupId}/leave",
    summary: "Leave a group",
    description: "Leave the group (the owner must transfer ownership first, unless they are the last member).",
    tags: [API_TAGS.members.name],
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
  },
);

const transferOwnershipRoute = defineRoute(
  { access: "owner" },
  {
    method: "post",
    operationId: "transferOwnership",
    path: "/groups/{groupId}/transfer-ownership",
    summary: "Transfer ownership",
    description: "Transfer ownership to another member (owner only).",
    tags: [API_TAGS.members.name],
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
      413: payloadTooLargeResponse,
    },
  },
);

const removeMemberRoute = defineRoute(
  { access: "owner" },
  {
    method: "delete",
    operationId: "removeMember",
    path: "/groups/{groupId}/members/{userId}",
    summary: "Remove a member",
    description: "Remove an account from the group (owner only; its participant stays, unlinked).",
    tags: [API_TAGS.members.name],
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
  },
);

/**
 * Creates the routes of the members of a group: leave, transfer and removal.
 *
 * They are online only, outside the mutations of the group. Each writes its rows of the group log.
 *
 * @param dependencies - Database and clock.
 * @returns The router, to mount on the versioned API behind the session and membership checks.
 */
export function createMembersRouter(dependencies: GroupsRouterDependencies): OpenAPIHono<GroupEnv> {
  const { db, now, onGroupLogAdvanced } = dependencies;

  return createRouter<GroupEnv>()
    .openapi(leaveRoute, async function handleLeave(c) {
      await leaveGroup(db, c.var.membership, now(), onGroupLogAdvanced);

      return c.body(null, 204);
    })
    .openapi(transferOwnershipRoute, async function handleTransferOwnership(c) {
      await transferOwnership(db, c.var.membership, c.req.valid("json").userId, now(), onGroupLogAdvanced);

      return c.body(null, 204);
    })
    .openapi(removeMemberRoute, async function handleRemoveMember(c) {
      await removeMember(db, c.var.membership, c.req.valid("param").userId, now(), onGroupLogAdvanced);

      return c.body(null, 204);
    });
}
