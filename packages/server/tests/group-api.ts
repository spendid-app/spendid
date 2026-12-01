import type { OpenAPIHono } from "@hono/zod-openapi";
import type { Kysely, Selectable } from "kysely";
import type { Database } from "../src/db/schema";
import { groupSchema } from "../src/models/groups";
import type { Group } from "../src/models/groups";
import { API_PREFIX } from "../src/utils/openapi";
import { requestAs } from "./accounts";

/** Body of `POST /v1/groups`. */
export type GroupCreateBody = {
  readonly id: string;
  readonly title: string;
  readonly currencyCode: string;
  readonly description?: string | null;
  readonly icon?: string | null;
};

/** Row of a group log, as stored. */
export type LogRow = Selectable<Database["change_log"]>;

/**
 * Builds the path of a route of one group.
 *
 * @param groupId - Group of the route.
 * @param suffix - Rest of the path after the group, such as `/leave`; none for the group itself.
 * @returns The path, with the prefix of the versioned API.
 */
export function groupPath(groupId: string, suffix = ""): string {
  return `${API_PREFIX}/groups/${groupId}${suffix}`;
}

/**
 * Creates a group through the API.
 *
 * @param app - Application to call.
 * @param token - Token of the creator's session.
 * @param body - Group to create.
 * @returns The group as its creator sees it.
 * @throws {Error} The creation did not answer 201.
 */
export async function createGroupAs(app: OpenAPIHono, token: string, body: GroupCreateBody): Promise<Group> {
  const response = await requestAs(app, "POST", `${API_PREFIX}/groups`, token, body);

  if (response.status !== 201) {
    throw new Error(`The creation of the group answered ${response.status}: ${await response.text()}`);
  }

  return groupSchema.parse(await response.json());
}

/**
 * Reads the log of a group, in the order of its numbers.
 *
 * @param db - Database of the application.
 * @param groupId - Group whose log is read.
 * @returns The rows of the log.
 */
export async function readLog(db: Kysely<Database>, groupId: string): Promise<LogRow[]> {
  return await db.selectFrom("change_log").selectAll().where("group_id", "=", groupId).orderBy("seq").execute();
}
