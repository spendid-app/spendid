import { createRoute } from "@hono/zod-openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { MAX_IMPORTED_CATEGORIES } from "@spendid/shared";
import { GROUP_IMPORT_PATH } from "../middlewares/membership";
import type { AccountEnv } from "../middlewares/session";
import { groupImportSchema } from "../models/group-import";
import { groupSchema } from "../models/groups";
import { importGroup } from "../services/group-import";
import type { GroupImportDependencies } from "../services/group-import";
import type { Clock } from "../utils/time";
import { createRouter } from "../utils/router";
import { errorResponse, foreignOriginResponse, unauthenticatedResponse } from "./responses";

const importGroupRoute = createRoute({
  method: "post",
  path: GROUP_IMPORT_PATH,
  summary:
    "Import a group JSON export as a new group, of which the account becomes the owner. Every identifier of the " +
    "export is regenerated, so importing the same file twice creates two independent groups.",
  request: {
    body: {
      required: true,
      content: { "application/json": { schema: groupImportSchema } },
    },
  },
  responses: {
    201: {
      description: "The new group as its owner sees it, linked to the participant the account chose or created.",
      content: { "application/json": { schema: groupSchema } },
    },
    400: errorResponse(
      "The export has an unknown format or version or breaks a rule of the groups, or the participant to link is " +
        "not an active participant of it (code invalid_request).",
    ),
    401: unauthenticatedResponse,
    403: foreignOriginResponse,
    409: errorResponse(
      "An active participant of the export has the name of the participant to create (code name_taken), or the " +
        "export holds more participants or expenses than a group of the instance may have, or more than " +
        `${MAX_IMPORTED_CATEGORIES} categories (code limit_reached).`,
    ),
    413: errorResponse(
      "The body is larger than the largest export of a group within the limits of the instance " +
        "(code payload_too_large).",
    ),
    429: errorResponse(
      "Too many imports from this account or address, or another import is running on the server; retry after the " +
        "delay of retry-after (code rate_limited).",
    ),
  },
});

/** What the import of a group needs from the server. */
export type GroupImportRouterDependencies = GroupImportDependencies & {
  /** Clock of the timestamps written. */
  readonly now: Clock;
};

/**
 * Creates the route of the import of a group, which needs an account.
 *
 * The body may hold the largest export of a group within the limits of the instance: the application limits it to
 * that, and reads a body sent in chunks only behind the session check and the rate limit of the imports.
 *
 * @param dependencies - Database, limits, clock and listener of the group logs.
 * @returns The router, to mount on the versioned API behind the session check.
 */
export function createGroupImportRouter(dependencies: GroupImportRouterDependencies): OpenAPIHono<AccountEnv> {
  const router = createRouter<AccountEnv>();

  return router.openapi(importGroupRoute, async function handleImportGroup(c) {
    return c.json(await importGroup(dependencies, c.var.account.userId, c.req.valid("json"), dependencies.now()), 201);
  });
}
