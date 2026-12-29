import { API_TAGS } from "../utils/openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";
import type { Kysely } from "kysely";
import type { Database } from "../db/schema";
import type { GroupEnv } from "../middlewares/membership";
import type { ClientEnv } from "../middlewares/client-version";
import type { AccountEnv } from "../middlewares/session";
import type { GroupLogListener } from "../models/group-log";
import { groupCreateSchema, groupPageSchema, groupParamsSchema, groupSchema } from "../models/groups";
import { pageQuerySchema } from "../models/fields";
import { createGroup } from "../services/groups/group-creation";
import type { GroupCreationDependencies } from "../services/groups/group-creation";
import { deleteGroup } from "../services/groups/group-deletion";
import { listGroups, readMemberGroup } from "../services/groups/groups";
import { createRouter } from "../utils/router";
import { defineRoute } from "./route-policy";
import type { Clock } from "../utils/time";
import { errorResponse, invalidRequestResponse } from "./responses";

const groupContent = { "application/json": { schema: groupSchema } };

const listGroupsRoute = defineRoute(
  { access: "account", rate: "list-groups", versioned: true },
  {
    method: "get",
    operationId: "listGroups",
    path: "/groups",
    summary: "List my groups",
    description:
      "Groups of the current user (cursor pagination), each with its summary: the balance of the member, the total " +
      "spent, the active participants and the newest entry of the activity.",
    tags: [API_TAGS.groups.name],
    request: { query: pageQuerySchema },
    responses: {
      200: {
        description: "One page of the groups of the account, deleted groups left out, each with its summary.",
        content: { "application/json": { schema: groupPageSchema } },
      },
      400: invalidRequestResponse,
    },
  },
);

const createGroupRoute = defineRoute(
  { access: "account", rate: "create-group", versioned: true },
  {
    method: "post",
    operationId: "createGroup",
    path: "/groups",
    summary: "Create a group",
    description:
      "Create a group with its participants (the client generates the identifiers), and say which one the creator is, " +
      "or that they are none of them. Everything is written, or nothing.",
    tags: [API_TAGS.groups.name],
    request: {
      body: { required: true, content: { "application/json": { schema: groupCreateSchema } } },
    },
    responses: {
      201: {
        description: "The group, with its creator as owner; the same answer when the creation is sent again.",
        content: groupContent,
      },
      400: errorResponse(
        "The group is invalid, or its identifier is already used by another group (code invalid_request).",
      ),
      409: errorResponse(
        "Two participants have the same name (code name_taken), or there are more of them than a group of the " +
          "instance may have (code limit_reached).",
      ),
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
      200: { description: "The group as the member sees it.", content: groupContent },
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
    request: { params: groupParamsSchema },
    responses: {
      204: { description: "Deleted; its former members get 410 group_deleted on it from then on." },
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

/** Creates the routes of the groups of the signed-in account: the list and the creation. */
export function createGroupsRouter(
  dependencies: GroupsRouterDependencies & GroupCreationDependencies,
): OpenAPIHono<AccountEnv & ClientEnv> {
  const { db, now } = dependencies;

  return createRouter<AccountEnv & ClientEnv>()
    .openapi(listGroupsRoute, async function handleListGroups(c) {
      return c.json(await listGroups(db, c.var.account.userId, c.req.valid("query"), c.var.knownValues), 200);
    })
    .openapi(createGroupRoute, async function handleCreateGroup(c) {
      return c.json(await createGroup(dependencies, c.var.account.userId, c.req.valid("json"), now()), 201);
    });
}

/** Creates the routes of one group, which the membership check lets through only for its members. */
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
