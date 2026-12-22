import { API_TAGS } from "../utils/openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";
import type { GroupEnv } from "../middlewares/membership";
import { groupParamsSchema } from "../models/groups";
import { memberParamsSchema, memberProfileListSchema, ownershipTransferSchema } from "../models/members";
import { leaveGroup, readMemberProfiles, removeMember, transferOwnership } from "../services/groups/members";
import { createRouter } from "../utils/router";
import { defineRoute } from "./route-policy";
import type { GroupsRouterDependencies } from "./groups";
import { errorResponse, memberNotFoundResponse } from "./responses";

const listMembersRoute = defineRoute(
  { access: "member" },
  {
    method: "get",
    operationId: "listMembers",
    path: "/groups/{groupId}/members",
    summary: "List members",
    description:
      "Member accounts of the group, with the participant each is linked to, its display name and its profile photo. " +
      "Outside the group log: a change of display name or photo shows here only, so clients read it again.",
    tags: [API_TAGS.members.name],
    request: { params: groupParamsSchema },
    responses: {
      200: {
        description: "Member accounts in the order of their identifiers.",
        content: { "application/json": { schema: memberProfileListSchema } },
      },
    },
  },
);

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
      409: errorResponse(
        "The owner cannot leave while other members remain; ownership must pass first (code " +
          "ownership_transfer_required).",
      ),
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
    request: {
      params: groupParamsSchema,
      body: { required: true, content: { "application/json": { schema: ownershipTransferSchema } } },
    },
    responses: {
      204: { description: "Transferred; the former owner stays as a member." },
      400: errorResponse("The body is invalid, or names the owner itself (code invalid_request)."),
      404: memberNotFoundResponse,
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
    request: { params: memberParamsSchema },
    responses: {
      204: { description: "Removed; the account gets 404 on the group from then on." },
      400: errorResponse("The account named is the owner itself, who leaves instead (code invalid_request)."),
      404: memberNotFoundResponse,
    },
  },
);

/**
 * Creates the routes of the members of a group: their list, leave, transfer and removal.
 *
 * They are online only, outside the mutations of the group. Each write writes its rows of the group log.
 */
export function createMembersRouter(dependencies: GroupsRouterDependencies): OpenAPIHono<GroupEnv> {
  const { db, now, onGroupLogAdvanced } = dependencies;

  return createRouter<GroupEnv>()
    .openapi(listMembersRoute, async function handleListMembers(c) {
      return c.json(await readMemberProfiles(db, c.var.membership.group.id), 200);
    })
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
