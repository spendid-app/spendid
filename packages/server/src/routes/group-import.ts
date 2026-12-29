import { API_TAGS } from "../utils/openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { MAX_CATEGORIES_PER_GROUP } from "@spendid/shared";
import { limitJsonValues } from "../middlewares/json-values";
import { GROUP_IMPORT_PATH } from "../middlewares/membership";
import type { AccountEnv } from "../middlewares/session";
import { GROUP_IMPORT_SCHEMA_NAME, groupImportSchema } from "../models/group-import";
import { maxGroupImportValues } from "../models/group-import-size";
import { groupSchema } from "../models/groups";
import { importGroup } from "../services/groups/group-import";
import type { GroupImportDependencies } from "../services/groups/group-import";
import { boundedImportSchema } from "../services/groups/group-import-bounds";
import type { Clock } from "../utils/time";
import { createRouter } from "../utils/router";
import { defineRoute } from "./route-policy";
import { errorResponse } from "./responses";

/** The route of the import without its body, whose schema depends on the limits of the instance. */
const IMPORT_ROUTE = {
  method: "post" as const,
  operationId: "importGroup",
  path: GROUP_IMPORT_PATH,
  summary: "Import a group",
  description:
    "Import a group JSON export as a new group, of which the account becomes the owner. Every identifier " +
    "of the export is regenerated, so importing the same file twice creates two independent groups.",
  tags: [API_TAGS.importExport.name],
  responses: {
    201: {
      description: "The new group as its owner sees it, linked to the participant the account chose or created.",
      content: { "application/json": { schema: groupSchema } },
    },
    400: errorResponse(
      "The export has an unknown format or version or breaks a rule of the groups, or the participant to link is " +
        "not an active participant of it, or the body took too long to arrive (code invalid_request).",
    ),
    409: errorResponse(
      "An active participant of the export has the name of the participant to create (code name_taken), or the " +
        "export holds more participants, expenses, or payers or shares of an expense than a group of the instance may " +
        "have, or more than " +
        `${MAX_CATEGORIES_PER_GROUP} categories (code limit_reached).`,
    ),
    413: errorResponse(
      "The body is larger than the largest export of a group within the limits of the instance " +
        "(code payload_too_large).",
    ),
    429: errorResponse(
      "The account already sends an import, the instance has no place for another one now, or too many requests " +
        "came from this account or address; " +
        "retry after the delay of retry-after (code rate_limited).",
    ),
  },
};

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
 */
export function createGroupImportRouter(dependencies: GroupImportRouterDependencies): OpenAPIHono<AccountEnv> {
  const importGroupRoute = defineRoute(
    { access: "account", bodyLimit: "group-import", rate: "import" },
    {
      ...IMPORT_ROUTE,
      middleware: limitJsonValues(maxGroupImportValues(dependencies.limits)),
      request: {
        body: {
          required: true,
          content: { "application/json": { schema: boundedImportSchema(dependencies.limits) } },
        },
      },
    },
  );

  const router = createRouter<AccountEnv>();

  router.openAPIRegistry.register(GROUP_IMPORT_SCHEMA_NAME, groupImportSchema);

  return router.openapi(importGroupRoute, async function handleImportGroup(c) {
    return c.json(await importGroup(dependencies, c.var.account.userId, c.req.valid("json"), dependencies.now()), 201);
  });
}
