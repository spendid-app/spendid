import { createRoute } from "@hono/zod-openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";
import type { Kysely } from "kysely";
import type { Database } from "../db/schema";
import { requireOwner } from "../middlewares/membership";
import type { GroupEnv } from "../middlewares/membership";
import type { AccountEnv } from "../middlewares/session";
import {
  groupCreateSchema,
  groupListQuerySchema,
  groupPageSchema,
  groupParamsSchema,
  groupSchema,
} from "../models/groups";
import { invitationTokenSchema } from "../models/invitations";
import { createGroup } from "../services/group-creation";
import { deleteGroup } from "../services/group-deletion";
import { listGroups, readMemberGroup } from "../services/groups";
import { regenerateInvitation } from "../services/invitation-regeneration";
import { createRouter } from "../utils/router";
import type { Clock } from "../utils/time";
import {
  errorResponse,
  foreignOriginResponse,
  groupDeletedResponse,
  groupNotFoundResponse,
  invalidRequestResponse,
  ownerOnlyResponse,
  unauthenticatedResponse,
} from "./responses";

const groupContent = { "application/json": { schema: groupSchema } };

const listGroupsRoute = createRoute({
  method: "get",
  path: "/groups",
  summary: "Groups of the current user (cursor pagination)",
  request: { query: groupListQuerySchema },
  responses: {
    200: {
      description: "One page of the groups of the account, deleted groups left out.",
      content: { "application/json": { schema: groupPageSchema } },
    },
    400: invalidRequestResponse,
    401: unauthenticatedResponse,
  },
});

const createGroupRoute = createRoute({
  method: "post",
  path: "/groups",
  summary: "Create a group (the client generates the id)",
  request: {
    body: {
      required: true,
      content: { "application/json": { schema: groupCreateSchema } },
    },
  },
  responses: {
    201: {
      description: "The group, with its creator as owner; the same answer when the creation is sent again.",
      content: groupContent,
    },
    400: errorResponse(
      "The group is invalid, or its identifier is already used by another group (code invalid_request).",
    ),
    401: unauthenticatedResponse,
    403: foreignOriginResponse,
  },
});

const getGroupRoute = createRoute({
  method: "get",
  path: "/groups/{groupId}",
  summary: "One group",
  request: { params: groupParamsSchema },
  responses: {
    200: {
      description: "The group as the member sees it.",
      content: groupContent,
    },
    401: unauthenticatedResponse,
    404: groupNotFoundResponse,
    410: groupDeletedResponse,
  },
});

const deleteGroupRoute = createRoute({
  method: "delete",
  path: "/groups/{groupId}",
  summary: "Delete the group (owner only, soft delete)",
  middleware: [requireOwner],
  request: { params: groupParamsSchema },
  responses: {
    204: { description: "Deleted; its former members get 410 group_deleted on it from then on." },
    401: unauthenticatedResponse,
    403: ownerOnlyResponse,
    404: groupNotFoundResponse,
    410: groupDeletedResponse,
  },
});

const regenerateInvitationRoute = createRoute({
  method: "post",
  path: "/groups/{groupId}/invitation/regenerate",
  summary: "Revoke the invitation link and create another (owner only)",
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
});

/** What the group routes need from the server. */
export type GroupsRouterDependencies = {
  readonly db: Kysely<Database>;
  /** Clock of the timestamps written. */
  readonly now: Clock;
};

/**
 * Creates the routes of the groups of the signed-in account: the list and the creation.
 *
 * @param dependencies - Database and clock.
 * @returns The router, to mount on the versioned API behind the session check.
 */
export function createGroupsRouter(dependencies: GroupsRouterDependencies): OpenAPIHono<AccountEnv> {
  const { db, now } = dependencies;

  return createRouter<AccountEnv>()
    .openapi(listGroupsRoute, async function handleListGroups(c) {
      return c.json(await listGroups(db, c.var.account.userId, c.req.valid("query")), 200);
    })
    .openapi(createGroupRoute, async function handleCreateGroup(c) {
      return c.json(await createGroup(db, c.var.account.userId, c.req.valid("json"), now()), 201);
    });
}

/**
 * Creates the routes of one group, which the membership check lets through only for its members.
 *
 * @param dependencies - Database and clock.
 * @returns The router, to mount on the versioned API behind the session and membership checks.
 */
export function createGroupRouter(dependencies: GroupsRouterDependencies): OpenAPIHono<GroupEnv> {
  const { db, now } = dependencies;

  return createRouter<GroupEnv>()
    .openapi(getGroupRoute, async function handleGetGroup(c) {
      const { group, userId } = c.var.membership;

      return c.json(await readMemberGroup(db, group.id, userId), 200);
    })
    .openapi(deleteGroupRoute, async function handleDeleteGroup(c) {
      await deleteGroup(db, c.var.membership, now());

      return c.body(null, 204);
    })
    .openapi(regenerateInvitationRoute, async function handleRegenerateInvitation(c) {
      return c.json(await regenerateInvitation(db, c.var.membership, now()), 200);
    });
}
