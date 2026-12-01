import { createRoute } from "@hono/zod-openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";
import type { Kysely } from "kysely";
import type { Database } from "../db/schema";
import type { InvitationEnv } from "../middlewares/invitation";
import { groupSchema } from "../models/groups";
import { invitationJoinSchema, invitationParamsSchema, invitationPreviewSchema } from "../models/invitations";
import { joinGroup, previewInvitation } from "../services/invitations";
import type { JoinLimits } from "../services/invitations";
import { createRouter } from "../utils/router";
import type { Clock } from "../utils/time";
import {
  errorResponse,
  foreignOriginResponse,
  invalidRequestResponse,
  rateLimitedResponse,
  unauthenticatedResponse,
} from "./responses";

const unknownLinkResponse = errorResponse("Unknown or revoked link, or the group was deleted (code not_found).");

const previewRoute = createRoute({
  method: "get",
  path: "/invitations/{token}",
  summary: "Preview a group before joining",
  request: { params: invitationParamsSchema },
  responses: {
    200: {
      description: "Title and participants that can be claimed.",
      content: { "application/json": { schema: invitationPreviewSchema } },
    },
    401: unauthenticatedResponse,
    404: unknownLinkResponse,
  },
});

const joinRoute = createRoute({
  method: "post",
  path: "/invitations/{token}/join",
  summary: "Join by claiming a participant or creating a new one",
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
    429: rateLimitedResponse,
  },
});

/** What the invitation routes need from the server. */
export type InvitationsRouterDependencies = {
  readonly db: Kysely<Database>;
  /** Clock of the timestamps written. */
  readonly now: Clock;
  readonly limits: JoinLimits;
};

/**
 * Creates the routes of an invitation link, which the invitation check lets through only for a current link.
 *
 * @param dependencies - Database, clock and limits of the instance.
 * @returns The router, to mount on the versioned API behind the session and invitation checks.
 */
export function createInvitationsRouter(dependencies: InvitationsRouterDependencies): OpenAPIHono<InvitationEnv> {
  const { db, now, limits } = dependencies;

  return createRouter<InvitationEnv>()
    .openapi(previewRoute, async function handlePreview(c) {
      return c.json(await previewInvitation(db, c.var.invitation), 200);
    })
    .openapi(joinRoute, async function handleJoin(c) {
      const group = await joinGroup(db, c.var.invitation, c.var.account.userId, c.req.valid("json"), limits, now());

      return c.json(group, 200);
    });
}
