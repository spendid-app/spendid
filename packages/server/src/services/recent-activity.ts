import { CHANGE_ENTITIES } from "@spendid/shared";
import type { Kysely } from "kysely";
import type { Database } from "../db/schema";
import { readTransaction } from "../db/transaction";
import type { KnownValues } from "../models/client-version";
import { formatRecentActivityCursor, parseRecentActivityCursor } from "../models/recent-activity";
import type { RecentActivityPage, RecentActivityQuery } from "../models/recent-activity";
import { readRecentLogRows, readRecentWindows } from "../repositories/recent-activity";
import { createLogger } from "../utils/logger";
import { EVERY_VALUE } from "./client-compatibility";
import { nameGroupEntries } from "./group-activity-entries";

const log = createLogger("sync");

/**
 * Reads one page of the recent activity of the groups of an account, newest first, backwards from an entry.
 *
 * The entries are those of the activity of each group, in the same shape, each with the identifier and title of its
 * group. Only the groups the account is a member of now count, archived and deleted ones left out: a group it left
 * or was removed from shows nothing. Entries are ordered by time, then number, then group, and read in one read
 * transaction, in a fixed number of queries whatever the number of groups: where the page starts in each group, then
 * the rows of the page from the latest of these starts on, which no row of the page is older than. An entry of an
 * entity kind that the app does not know is left out.
 *
 * @param userId - Signed-in account.
 * @param query - Cursor the page stops before, and the size of the page.
 * @param known - Values that the app that reads knows; every value by default.
 * @returns The page, and the `before` of the next one while older entries remain.
 */
export async function readRecentActivity(
  db: Kysely<Database>,
  userId: string,
  query: RecentActivityQuery,
  known: KnownValues = EVERY_VALUE,
): Promise<RecentActivityPage> {
  return await readTransaction(db, async (trx) => {
    const range = {
      before: query.before === undefined ? undefined : parseRecentActivityCursor(query.before),
      entities: CHANGE_ENTITIES.filter(known.entity),
      limit: query.limit + 1,
    };
    const windows = await readRecentWindows(trx, userId, range);
    const groups = new Map(
      windows.map((window) => [
        window.groupId,
        {
          id: window.groupId,
          title: window.title,
        },
      ]),
    );
    const rows = await readRecentLogRows(
      trx,
      windows.map((window) => window.groupId),
      Math.max(0, ...windows.map((window) => window.since)),
      range,
    );
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    const hasMore = rows.length > query.limit && last !== undefined;
    const entries = await nameGroupEntries(trx, page);

    log.debug("A page of the recent activity of an account is read.", {
      userId,
      entries: entries.length,
      hasMore,
    });

    return {
      entries: entries.flatMap(({ row, entry }) => {
        const group = groups.get(row.groupId);

        return group === undefined ? [] : [Object.assign(entry, { group })];
      }),
      nextBefore: hasMore ? formatRecentActivityCursor(last) : null,
    };
  });
}
