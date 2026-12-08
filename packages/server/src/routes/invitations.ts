import { API_TAGS } from "../utils/openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";
import type { Kysely } from "kysely";
import type { Database } from "../db/schema";
import type { InvitationEnv } from "../middlewares/invitation";
import { requireOwner } from "../middlewares/membership";
import type { GroupEnv } from "../middlewares/membership";
import type { GroupLogListener } from "../models/group-log";
import { groupParamsSchema, groupSchema } from "../models/groups";
import {
  invitationJoinSchema,
  invitationParamsSchema,
  invitationPreviewSchema,
  invitationTokenSchema,
} from "../models/invitations";
import { joinGroup } from "../services/group-join";
import type { JoinLimits } from "../services/group-join";
import { regenerateInvitation } from "../services/invitation-regeneration";
import { previewInvitation } from "../services/invitations";
import { createRouter } from "../utils/router";
import { defineRoute } from "./route-policy";
import type { Clock } from "../utils/time";
import type { GroupsRouterDependencies } from "./groups";
import {
  errorResponse,
  foreignOriginResponse,
  groupDeletedResponse,
  groupNotFoundResponse,
  invalidRequestResponse,
  ownerOnlyResponse,
  payloadTooLargeResponse,
  rateLimitedResponse,
  unauthenticatedResponse,
  unknownLinkResponse,
} from "./responses";

const previewRoute = defineRoute(
  { access: "invitation" },
  {
    method: "get",
    operationId: "previewInvitation",
    path: "/invitations/{token}",
    summary: "Preview an invitation",
    description: "Preview a group before joining.",
    tags: [API_TAGS.members.name],
    request: { params: invitationParamsSchema },
    responses: {
      200: {
        description: "Title and participants that can be claimed.",
        content: { "application/json": { schema: invitationPreviewSchema } },
      },
      401: unauthenticatedResponse,
      404: unknownLinkResponse,
    },
  },
);

const joinRoute = defineRoute(
  {
    access: "invitation",
    rate: "join",
  },
  {
    method: "post",
    operationId: "joinGroup",
    path: "/invitations/{token}/join",
    summary: "Join a group",
    description: "Join by claiming a participant or creating a new one.",
    tags: [API_TAGS.members.name],
    request: {
      params: invitationParamsSchema,
      body: {
        required: true,
        content: { "application/json": { schema: invitationJoinSchema } },
      },
    },
    responses: {
      200: {
        description: "The group as the new member sees it.",
        content: { "application/json": { schema: groupSchema } },
      },
      400: invalidRequestResponse,
      401: unauthenticatedResponse,
      403: foreignOriginResponse,
      404: unknownLinkResponse,
      409: errorResponse(
        "The participant is already linked to another account (code participant_taken), the account is already a " +
          "member of the group (code already_member), the name of the new participant is already used in the group " +
          "(code name_taken), or the group already has the maximum number of participants (code limit_reached).",
      ),
      413: payloadTooLargeResponse,
      429: rateLimitedResponse,
    },
  },
);

const regenerateInvitationRoute = defineRoute(
  { access: "owner" },
  {
    method: "post",
    operationId: "regenerateInvitation",
    path: "/groups/{groupId}/invitation/regenerate",
    summary: "Regenerate the invitation",
    description: "Revoke the invitation link and create another (owner only).",
    tags: [API_TAGS.members.name],
    middleware: [requireOwner],
    request: { params: groupParamsSchema },
    responses: {
      200: {
        description:
          "The token of the new link; the previous one no longer leads to the group. The group rev goes up and its " +
          "log gets a group row, so every member reads the new link.",
        content: { "application/json": { schema: invitationTokenSchema } },
      },
      401: unauthenticatedResponse,
      403: ownerOnlyResponse,
      404: groupNotFoundResponse,
      410: groupDeletedResponse,
    },
  },
);

/** What the invitation routes need from the server. */
export type InvitationsRouterDependencies = {
  readonly db: Kysely<Database>;
  /** Clock of the timestamps written. */
  readonly now: Clock;
  readonly limits: JoinLimits;
  /** Told after the commit of each write to the log of a group. */
  readonly onGroupLogAdvanced: GroupLogListener;
};

/**
 * Creates the routes of an invitation link, which the invitation check lets through only for a current link.
 *
 * @param dependencies - Database, clock and limits of the instance.
 * @returns The router, to mount on the versioned API behind the session and invitation checks.
 */
export function createInvitationsRouter(dependencies: InvitationsRouterDependencies): OpenAPIHono<InvitationEnv> {
  const { db, now, limits, onGroupLogAdvanced } = dependencies;

  return createRouter<InvitationEnv>()
    .openapi(previewRoute, async function handlePreview(c) {
      return c.json(await previewInvitation(db, c.var.invitation), 200);
    })
    .openapi(joinRoute, async function handleJoin(c) {
      const group = await joinGroup(
        db,
        c.var.invitation,
        c.var.account.userId,
        c.req.valid("json"),
        limits,
        now(),
        onGroupLogAdvanced,
      );

      return c.json(group, 200);
    });
}

/**
 * Creates the route of the invitation link of one group that its owner calls: the regeneration of the link.
 *
 * @param dependencies - Database and clock.
 * @returns The router, to mount on the versioned API behind the session and membership checks.
 */
export function createGroupInvitationRouter(dependencies: GroupsRouterDependencies): OpenAPIHono<GroupEnv> {
  const { db, now, onGroupLogAdvanced } = dependencies;

  return createRouter<GroupEnv>().openapi(regenerateInvitationRoute, async function handleRegenerateInvitation(c) {
    return c.json(await regenerateInvitation(db, c.var.membership, now(), onGroupLogAdvanced), 200);
  });
}
