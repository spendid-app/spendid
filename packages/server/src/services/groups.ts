import type { Kysely } from "kysely";
import type { Database, Executor } from "../db/schema";
import type { Group, GroupListQuery, GroupPage } from "../models/groups";
import { findMemberGroup, listMemberGroups } from "../repositories/member-groups";
import { ApiError } from "../utils/errors";

/**
 * Reads a group as one of its members sees it.
 *
 * @param groupId - Group to read.
 * @param userId - Member whose role, archive and participant are read.
 * @returns The group.
 * @throws {ApiError} `not_found` when the account is no longer a member of the group, or the group is deleted.
 */
export async function readMemberGroup(executor: Executor, groupId: string, userId: string): Promise<Group> {
  const group = await findMemberGroup(executor, groupId, userId);

  if (group === undefined) {
    throw new ApiError("not_found", "The group does not exist or is not shared with this account.");
  }

  return group;
}

/**
 * Reads one page of the groups of the signed-in account, deleted groups left out.
 *
 * @param userId - Signed-in account.
 * @param query - Size of the page and cursor of the previous one.
 * @returns The page, with the cursor of the next one or `null` on the last page.
 */
export async function listGroups(db: Kysely<Database>, userId: string, query: GroupListQuery): Promise<GroupPage> {
  const groups = await listMemberGroups(db, userId, {
    after: query.cursor,
    limit: query.limit + 1,
  });
  const items = groups.slice(0, query.limit);
  const last = items.at(-1);

  return {
    items,
    nextCursor: groups.length > query.limit && last !== undefined ? last.id : null,
  };
}
