import { z } from "@hono/zod-openapi";
import { API_TAGS } from "../utils/openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";
import type { GroupEnv } from "../middlewares/membership";
import { groupExportSchema } from "../models/group-export";
import { groupParamsSchema } from "../models/groups";
import { readGroupCsv } from "../services/group-csv";
import { readGroupExport } from "../services/group-export";
import { createRouter } from "../utils/router";
import { defineRoute } from "./route-policy";
import type { GroupsRouterDependencies } from "./groups";
import { groupDeletedResponse, groupNotFoundResponse, rateLimitedResponse, unauthenticatedResponse } from "./responses";

/** Media type of the CSV export, in UTF-8. */
const CSV_CONTENT_TYPE = "text/csv; charset=utf-8";

/** Paths of the exports of a group, in the syntax of Hono, for their rate limit. */
export const GROUP_EXPORT_PATHS: readonly string[] = ["/groups/:groupId/export.csv", "/groups/:groupId/export.json"];

const exportCsvRoute = defineRoute(
  {
    access: "member",
    rate: "export",
  },
  {
    method: "get",
    operationId: "exportGroupCsv",
    path: "/groups/{groupId}/export.csv",
    summary: "Export expenses as CSV",
    description:
      "CSV export of the group's expenses. An apostrophe goes before any =, +, -, @, tab or carriage " +
      "return that starts a cell, past leading spaces, and before any of them or a quote that follows a " +
      "semicolon or a line break inside a cell, so that a spreadsheet, even one that splits cells on " +
      "semicolons, shows user text instead of running it as a formula.",
    tags: [API_TAGS.importExport.name],
    request: { params: groupParamsSchema },
    responses: {
      200: {
        description:
          "One row per live expense, in the order of their dates: date, title, type, category, description, amount " +
          "and currency, then what each participant paid and owes. Header in the language of the account.",
        content: { "text/csv": { schema: z.string() } },
      },
      401: unauthenticatedResponse,
      404: groupNotFoundResponse,
      410: groupDeletedResponse,
      429: rateLimitedResponse,
    },
  },
);

const exportJsonRoute = defineRoute(
  {
    access: "member",
    rate: "export",
  },
  {
    method: "get",
    operationId: "exportGroupJson",
    path: "/groups/{groupId}/export.json",
    summary: "Export a group as JSON",
    description: "JSON export of the group (no payment methods, no accounts), re-importable.",
    tags: [API_TAGS.importExport.name],
    request: { params: groupParamsSchema },
    responses: {
      200: {
        description:
          "Settings, participants, categories and live expenses of the group, never an account, a membership, a " +
          "payment method, the invitation link or a photo; POST /groups/import turns it into a new group.",
        content: { "application/json": { schema: groupExportSchema } },
      },
      401: unauthenticatedResponse,
      404: groupNotFoundResponse,
      410: groupDeletedResponse,
      429: rateLimitedResponse,
    },
  },
);

/**
 * Names the file of an export after its group, so that a browser saves it instead of showing it.
 *
 * @param groupId - Group exported.
 * @param extension - Extension of the file, `csv` or `json`.
 */
function attachment(groupId: string, extension: string): string {
  return `attachment; filename="spendid-group-${groupId}.${extension}"`;
}

/**
 * Creates the routes of the exports of a group, open to every member.
 *
 * @param dependencies - Database and clock of the server.
 * @returns The router, to mount on the versioned API behind the session and membership checks.
 */
export function createGroupExportRouter(dependencies: GroupsRouterDependencies): OpenAPIHono<GroupEnv> {
  const { db, now } = dependencies;

  return createRouter<GroupEnv>()
    .openapi(exportCsvRoute, async function handleExportCsv(c) {
      const { group, userId } = c.var.membership;

      return c.body(await readGroupCsv(db, group.id, userId, now()), 200, {
        "content-type": CSV_CONTENT_TYPE,
        "content-disposition": attachment(group.id, "csv"),
        "x-content-type-options": "nosniff",
      });
    })
    .openapi(exportJsonRoute, async function handleExportJson(c) {
      const { group } = c.var.membership;

      return c.json(await readGroupExport(db, group.id, now()), 200, {
        "content-disposition": attachment(group.id, "json"),
      });
    });
}
