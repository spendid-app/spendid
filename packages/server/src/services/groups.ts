import type { Kysely } from "kysely";
import type { Database, Executor } from "../db/schema";
import { readTransaction } from "../db/transaction";
import type { KnownValues } from "../models/client-version";
import type { Group, GroupListQuery, GroupPage } from "../models/groups";
import { findMemberGroup, listMemberGroups } from "../repositories/member-groups";
import { ApiError } from "../utils/errors";
import { createLogger } from "../utils/logger";
import { cutPage } from "../utils/pagination";
import { EVERY_VALUE } from "./client-compatibility";
import { readGroupSummaries } from "./group-summaries";

const log = createLogger("groups");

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
 * Reads one page of the groups of the signed-in account, deleted groups left out, each with its summary.
 *
 * The page and its summaries are read in one read transaction, in a fixed number of queries whatever the number of
 * groups.
 *
 * @param userId - Signed-in account.
 * @param query - Size of the page and cursor of the previous one.
 * @param known - Values that the app that reads knows; every value by default.
 * @returns The page, with the cursor of the next one or `null` on the last page.
 */
export async function listGroups(
  db: Kysely<Database>,
  userId: string,
  query: GroupListQuery,
  known: KnownValues = EVERY_VALUE,
): Promise<GroupPage> {
  return await readTransaction(db, async (trx) => {
    const groups = await listMemberGroups(trx, userId, {
      after: query.cursor,
      limit: query.limit + 1,
    });
    const { items, hasMore } = cutPage(groups, query.limit);
    const last = items.at(-1);
    const summaryOf = await readGroupSummaries(
      trx,
      userId,
      items.map((group) => group.id),
      known,
    );

    log.debug("A page of the groups of an account is read.", {
      userId,
      groups: items.length,
    });

    return {
      items: items.map((group) => Object.assign(group, { summary: summaryOf(group.id) })),
      nextCursor: hasMore && last !== undefined ? last.id : null,
    };
  });
}
