import { createRoute, z } from "@hono/zod-openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { MEMBER_ROLES } from "@spendid/shared";
import type { Context, TypedResponse } from "hono";
import type { InvitationEnv } from "../src/middlewares/invitation";
import { requireOwner } from "../src/middlewares/membership";
import type { GroupEnv } from "../src/middlewares/membership";
import { createRouter } from "../src/utils/router";

/** Path of the group itself, which the contract does not use with `PUT`. */
export const GROUP_PROBE_PATH = "/groups/{groupId}";

/** Path of a probe that any member may call. */
export const MEMBER_PROBE_PATH = "/groups/{groupId}/probe";

/** Path of a probe that only the owner may call, with a required body. */
export const OWNER_PROBE_PATH = "/groups/{groupId}/probe/owner";

/** Body that the owner probe accepts. */
export const OWNER_PROBE_BODY = { confirmed: true };

/** Membership that the group probes answer. */
export const membershipBodySchema = z.object({
  userId: z.string(),
  group: z.object({
    id: z.string(),
    title: z.string(),
    currency: z.string(),
  }),
  role: z.enum(MEMBER_ROLES),
  participantId: z.string(),
});

/** Invitation that the invitation probes answer. */
export const invitationBodySchema = z.object({ groupId: z.string() });

const groupParams = z.object({ groupId: z.string() });

const tokenParams = z.object({ token: z.string() });

const membershipResponses = {
  200: {
    description: "The membership of the caller.",
    content: { "application/json": { schema: membershipBodySchema } },
  },
};

const invitationResponses = {
  200: {
    description: "The invitation resolved from the token.",
    content: { "application/json": { schema: invitationBodySchema } },
  },
};

type JsonResponse<Body> = Response & TypedResponse<Body, 200, "json">;

function answerMembership(c: Context<GroupEnv>): JsonResponse<z.infer<typeof membershipBodySchema>> {
  return c.json(c.var.membership, 200);
}

function answerInvitation(c: Context<InvitationEnv>): JsonResponse<z.infer<typeof invitationBodySchema>> {
  return c.json(c.var.invitation, 200);
}

/**
 * Creates routes of a group that exist only in the tests, to mount behind the middlewares of the application.
 *
 * Each answers the membership that the middleware gave it.
 */
export function createGroupProbeRouter(): OpenAPIHono<GroupEnv> {
  return createRouter<GroupEnv>()
    .openapi(
      createRoute({
        method: "put",
        path: GROUP_PROBE_PATH,
        request: { params: groupParams },
        responses: membershipResponses,
      }),
      answerMembership,
    )
    .openapi(
      createRoute({
        method: "get",
        path: MEMBER_PROBE_PATH,
        request: { params: groupParams },
        responses: membershipResponses,
      }),
      answerMembership,
    )
    .openapi(
      createRoute({
        method: "post",
        path: OWNER_PROBE_PATH,
        middleware: [requireOwner],
        request: {
          params: groupParams,
          body: {
            required: true,
            content: { "application/json": { schema: z.object({ confirmed: z.literal(true) }) } },
          },
        },
        responses: membershipResponses,
      }),
      answerMembership,
    );
}

/**
 * Creates the invitation routes of the contract, which exist only in the tests until the group routes serve them.
 *
 * Each answers the invitation that the middleware resolved. A route of the application on the same path answers first.
 */
export function createInvitationProbeRouter(): OpenAPIHono<InvitationEnv> {
  return createRouter<InvitationEnv>()
    .openapi(
      createRoute({
        method: "get",
        path: "/invitations/{token}",
        request: { params: tokenParams },
        responses: invitationResponses,
      }),
      answerInvitation,
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/invitations/{token}/join",
        request: { params: tokenParams },
        responses: invitationResponses,
      }),
      answerInvitation,
    );
}
