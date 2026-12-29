import { API_TAGS } from "../utils/openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";
import type { GroupEnv } from "../middlewares/membership";
import { groupParamsSchema } from "../models/groups";
import {
  memberParamsSchema,
  memberParticipantSchema,
  memberProfileListSchema,
  ownershipTransferSchema,
} from "../models/members";
import { changeMemberParticipant } from "../services/groups/member-participant";
import {
  leaveGroup,
  readMemberProfiles,
  removeMember,
  transferOwnership,
  unlinkMember,
} from "../services/groups/members";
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
      "Member accounts of the group, with the participant each is linked to, if any, its display name and its " +
      "profile photo. Outside the group log: a change of display name or photo shows here only, so clients read it again.",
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

const linkParticipantRoute = defineRoute(
  { access: "member", rate: "link-participant" },
  {
    method: "put",
    operationId: "linkParticipant",
    path: "/groups/{groupId}/members/me/participant",
    summary: "Link myself to a participant",
    description:
      "Link the current user to an active participant that no account is linked to, in place of the one they were " +
      "linked to if any, which stays in the group.",
    tags: [API_TAGS.members.name],
    request: {
      params: groupParamsSchema,
      body: { required: true, content: { "application/json": { schema: memberParticipantSchema } } },
    },
    responses: {
      204: { description: "Linked; a link that already stood changes nothing." },
      400: errorResponse("The body is invalid, or the participant is not in the group (code invalid_request)."),
      409: errorResponse("The participant is archived or already linked to an account (code participant_taken)."),
    },
  },
);

const unlinkParticipantRoute = defineRoute(
  { access: "member", rate: "link-participant" },
  {
    method: "delete",
    operationId: "unlinkParticipant",
    path: "/groups/{groupId}/members/me/participant",
    summary: "Unlink myself from my participant",
    description:
      "Unlink the current user from their participant: they stay a member, and are none of the participants.",
    tags: [API_TAGS.members.name],
    request: { params: groupParamsSchema },
    responses: {
      204: { description: "Unlinked; the participant stays in the group, with its expenses and its balance." },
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
    description:
      "Remove an account from the group (owner only; its participant stays, unlinked). The invitation link, which the " +
      "account could read, is replaced: the previous one stops working.",
    tags: [API_TAGS.members.name],
    request: { params: memberParamsSchema },
    responses: {
      204: { description: "Removed; the account gets 404 on the group from then on." },
      400: errorResponse("The account named is the owner itself, who leaves instead (code invalid_request)."),
      404: memberNotFoundResponse,
    },
  },
);

const unlinkMemberParticipantRoute = defineRoute(
  { access: "owner" },
  {
    method: "delete",
    operationId: "unlinkMemberParticipant",
    path: "/groups/{groupId}/members/{userId}/participant",
    summary: "Unlink a member from their participant",
    description:
      "Unlink another account from its participant (owner only): it stays a member, and is none of the participants.",
    tags: [API_TAGS.members.name],
    request: { params: memberParamsSchema },
    responses: {
      204: { description: "Unlinked; a member who was none of the participants changes nothing." },
      400: errorResponse(
        "The account named is the owner itself, who unlinks themselves instead (code invalid_request).",
      ),
      404: memberNotFoundResponse,
    },
  },
);

/**
 * Creates the routes of the members of a group: their list, their participants, leave, transfer and removal.
 *
 * They are online only, outside the mutations of the group. Each write writes its rows of the group log.
 */
export function createMembersRouter(dependencies: GroupsRouterDependencies): OpenAPIHono<GroupEnv> {
  const { db, now, onGroupLogAdvanced } = dependencies;

  return (
    createRouter<GroupEnv>()
      .openapi(listMembersRoute, async function handleListMembers(c) {
        return c.json(await readMemberProfiles(db, c.var.membership.group.id), 200);
      })
      .openapi(leaveRoute, async function handleLeave(c) {
        await leaveGroup(db, c.var.membership, now(), onGroupLogAdvanced);

        return c.body(null, 204);
      })
      .openapi(linkParticipantRoute, async function handleLinkParticipant(c) {
        const { participantId } = c.req.valid("json");

        await changeMemberParticipant(db, c.var.membership, participantId, now(), onGroupLogAdvanced);

        return c.body(null, 204);
      })
      .openapi(unlinkParticipantRoute, async function handleUnlinkParticipant(c) {
        await changeMemberParticipant(db, c.var.membership, null, now(), onGroupLogAdvanced);

        return c.body(null, 204);
      })
      /* After the route of "me", which the parameter of this path would take too. */
      .openapi(unlinkMemberParticipantRoute, async function handleUnlinkMemberParticipant(c) {
        await unlinkMember(db, c.var.membership, c.req.valid("param").userId, now(), onGroupLogAdvanced);

        return c.body(null, 204);
      })
      .openapi(transferOwnershipRoute, async function handleTransferOwnership(c) {
        await transferOwnership(db, c.var.membership, c.req.valid("json").userId, now(), onGroupLogAdvanced);

        return c.body(null, 204);
      })
      .openapi(removeMemberRoute, async function handleRemoveMember(c) {
        await removeMember(db, c.var.membership, c.req.valid("param").userId, now(), onGroupLogAdvanced);

        return c.body(null, 204);
      })
  );
}
