import { z } from "@hono/zod-openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { MEMBER_ROLES } from "@spendid/shared";
import type { Context, TypedResponse } from "hono";
import type { GroupEnv } from "../src/middlewares/membership";
import { defineRoute } from "../src/routes/route-policy";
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

const groupParams = z.object({ groupId: z.string() });

const membershipResponses = {
  200: {
    description: "The membership of the caller.",
    content: { "application/json": { schema: membershipBodySchema } },
  },
};

type JsonResponse<Body> = Response & TypedResponse<Body, 200, "json">;

function answerMembership(c: Context<GroupEnv>): JsonResponse<z.infer<typeof membershipBodySchema>> {
  return c.json(c.var.membership, 200);
}

/**
 * Creates routes of a group that exist only in the tests, to mount behind the middlewares of the application.
 *
 * Each answers the membership that the middleware gave it.
 */
export function createGroupProbeRouter(): OpenAPIHono<GroupEnv> {
  return createRouter<GroupEnv>()
    .openapi(
      defineRoute(
        { access: "member" },
        {
          method: "put",
          path: GROUP_PROBE_PATH,
          request: { params: groupParams },
          responses: membershipResponses,
        },
      ),
      answerMembership,
    )
    .openapi(
      defineRoute(
        { access: "member" },
        {
          method: "get",
          path: MEMBER_PROBE_PATH,
          request: { params: groupParams },
          responses: membershipResponses,
        },
      ),
      answerMembership,
    )
    .openapi(
      defineRoute(
        { access: "owner" },
        {
          method: "post",
          path: OWNER_PROBE_PATH,
          request: {
            params: groupParams,
            body: {
              required: true,
              content: { "application/json": { schema: z.object({ confirmed: z.literal(true) }) } },
            },
          },
          responses: membershipResponses,
        },
      ),
      answerMembership,
    );
}
