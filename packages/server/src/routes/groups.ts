import { API_TAGS } from "../utils/openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";
import type { Kysely } from "kysely";
import type { Database } from "../db/schema";
import { requireOwner } from "../middlewares/membership";
import type { GroupEnv } from "../middlewares/membership";
import type { ClientEnv } from "../middlewares/client-version";
import type { AccountEnv } from "../middlewares/session";
import type { GroupLogListener } from "../models/group-log";
import {
  groupCreateSchema,
  groupListQuerySchema,
  groupPageSchema,
  groupParamsSchema,
  groupSchema,
} from "../models/groups";
import { createGroup } from "../services/group-creation";
import { deleteGroup } from "../services/group-deletion";
import { listGroups, readMemberGroup } from "../services/groups";
import { createRouter } from "../utils/router";
import { defineRoute } from "./route-policy";
import type { Clock } from "../utils/time";
import {
  clientTooOldResponse,
  errorResponse,
  foreignOriginResponse,
  groupDeletedResponse,
  groupNotFoundResponse,
  invalidRequestResponse,
  ownerOnlyResponse,
  payloadTooLargeResponse,
  unauthenticatedResponse,
} from "./responses";

const groupContent = { "application/json": { schema: groupSchema } };

const listGroupsRoute = defineRoute(
  {
    access: "account",
    versioned: true,
  },
  {
    method: "get",
    operationId: "listGroups",
    path: "/groups",
    summary: "List my groups",
    description:
      "Groups of the current user (cursor pagination), each with its summary: the balance of the member, the total " +
      "spent, the active participants and the newest entry of the activity.",
    tags: [API_TAGS.groups.name],
    request: { query: groupListQuerySchema },
    responses: {
      200: {
        description: "One page of the groups of the account, deleted groups left out, each with its summary.",
        content: { "application/json": { schema: groupPageSchema } },
      },
      400: invalidRequestResponse,
      401: unauthenticatedResponse,
      426: clientTooOldResponse,
    },
  },
);

const createGroupRoute = defineRoute(
  {
    access: "account",
    versioned: true,
  },
  {
    method: "post",
    operationId: "createGroup",
    path: "/groups",
    summary: "Create a group",
    description: "Create a group (the client generates the id).",
    tags: [API_TAGS.groups.name],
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
      413: payloadTooLargeResponse,
      426: clientTooOldResponse,
    },
  },
);

const getGroupRoute = defineRoute(
  { access: "member" },
  {
    method: "get",
    operationId: "getGroup",
    path: "/groups/{groupId}",
    summary: "Get a group",
    tags: [API_TAGS.groups.name],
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
  },
);

const deleteGroupRoute = defineRoute(
  { access: "owner" },
  {
    method: "delete",
    operationId: "deleteGroup",
    path: "/groups/{groupId}",
    summary: "Delete a group",
    description: "Delete the group (owner only, soft delete).",
    tags: [API_TAGS.groups.name],
    middleware: [requireOwner],
    request: { params: groupParamsSchema },
    responses: {
      204: { description: "Deleted; its former members get 410 group_deleted on it from then on." },
      401: unauthenticatedResponse,
      403: ownerOnlyResponse,
      404: groupNotFoundResponse,
      410: groupDeletedResponse,
    },
  },
);

/** What the group routes need from the server. */
export type GroupsRouterDependencies = {
  readonly db: Kysely<Database>;
  /** Clock of the timestamps written. */
  readonly now: Clock;
  /** Told after the commit of each write to the log of a group. */
  readonly onGroupLogAdvanced: GroupLogListener;
};

/**
 * Creates the routes of the groups of the signed-in account: the list and the creation.
 *
 * @param dependencies - Database and clock.
 * @returns The router, to mount on the versioned API behind the session check.
 */
export function createGroupsRouter(dependencies: GroupsRouterDependencies): OpenAPIHono<AccountEnv & ClientEnv> {
  const { db, now, onGroupLogAdvanced } = dependencies;

  return createRouter<AccountEnv & ClientEnv>()
    .openapi(listGroupsRoute, async function handleListGroups(c) {
      return c.json(await listGroups(db, c.var.account.userId, c.req.valid("query"), c.var.knownValues), 200);
    })
    .openapi(createGroupRoute, async function handleCreateGroup(c) {
      return c.json(await createGroup(db, c.var.account.userId, c.req.valid("json"), now(), onGroupLogAdvanced), 201);
    });
}

/**
 * Creates the routes of one group, which the membership check lets through only for its members.
 *
 * @param dependencies - Database and clock.
 * @returns The router, to mount on the versioned API behind the session and membership checks.
 */
export function createGroupRouter(dependencies: GroupsRouterDependencies): OpenAPIHono<GroupEnv> {
  const { db, now, onGroupLogAdvanced } = dependencies;

  return createRouter<GroupEnv>()
    .openapi(getGroupRoute, async function handleGetGroup(c) {
      const { group, userId } = c.var.membership;

      return c.json(await readMemberGroup(db, group.id, userId), 200);
    })
    .openapi(deleteGroupRoute, async function handleDeleteGroup(c) {
      await deleteGroup(db, c.var.membership, now(), onGroupLogAdvanced);

      return c.body(null, 204);
    });
}
