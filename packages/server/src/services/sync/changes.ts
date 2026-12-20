import { isoTime } from "../../utils/time";
import type { Kysely } from "kysely";
import type { Database } from "../../db/schema";
import { readTransaction } from "../../db/transaction";
import type { Change, ChangesPage, ChangesQuery } from "../../models/changes";
import type { KnownValues } from "../../models/client-version";
import type { GroupMembership } from "../../models/memberships";
import { readLogAfter } from "../../repositories/change-log-reads";
import type { LoggedChange } from "../../repositories/change-log-reads";
import { createLogger } from "../../utils/logger";
import { cutPage } from "../../utils/pagination";
import { EVERY_VALUE, changesForClient } from "./client-compatibility";
import { parseLogSummary } from "../groups/log-entries";
import { readViews } from "./entity-views";
import type { EntityView } from "./entity-views";
import { readMembership } from "../groups/membership-access";
import { isResetRequired } from "./restore-detection";

const log = createLogger("sync");

/** Page that sends the client back to the snapshot: no entry, and nothing to catch up from. */
const RESET_PAGE: ChangesPage = { changes: [], nextSeq: 0, nextEntryId: null, hasMore: false, resetRequired: true };

/** Last log entry a page covers: what the client sends to request the next one. */
type NextPoint = Pick<ChangesPage, "nextSeq" | "nextEntryId">;

/**
 * Tells where the next page starts.
 *
 * @param covered - Entries of the log the page covers, those the app is not sent included.
 * @param query - Query of the page, its last entry already checked against the log.
 * @returns The last covered entry, or the one of the query when the page covers none.
 */
function nextPointOf(covered: readonly LoggedChange[], query: ChangesQuery): NextPoint {
  const last = covered.at(-1);

  if (last !== undefined) {
    return { nextSeq: last.seq, nextEntryId: last.entryId };
  }

  return { nextSeq: query.since, nextEntryId: query.since === 0 ? null : (query.sinceEntryId ?? null) };
}

function toChange(entry: LoggedChange, view: EntityView): Change {
  return {
    seq: entry.seq,
    entryId: entry.entryId,
    entity: entry.entity,
    entityId: entry.entityId,
    op: entry.op,
    rev: view.rev,
    data: view.data,
    summary: parseLogSummary(entry.summary),
    actorUserId: entry.actorUserId,
    at: isoTime(entry.createdAt),
  };
}

/**
 * Reads one page of the log of a group after the last entry a client applied, with the current view of each entity.
 *
 * The membership of the caller, the page, its views and the check of the client's last entry are read in one read
 * transaction, so that a write committed meanwhile shows in none of them or in all of them: a member removed or a
 * group deleted since the membership check of the route reads nothing. Each entry carries the view of its entity at
 * the time of the read, not at the time of the entry: a client applies the pages in one go, once `hasMore` is false.
 *
 * @param membership - Member who reads the log, whose group is read.
 * @param query - Last entry the client applied, and the size of the page.
 * @param known - Values that the app that reads knows; every value by default.
 * @returns The page, or an empty page with `resetRequired` when the client must reload the snapshot.
 * @throws {ApiError} `not_found` when the caller is no longer a member or the group no longer exists,
 *   `group_deleted` when the group was deleted.
 */
export async function readChanges(
  db: Kysely<Database>,
  membership: GroupMembership,
  query: ChangesQuery,
  known: KnownValues = EVERY_VALUE,
): Promise<ChangesPage> {
  const groupId = membership.group.id;

  return await readTransaction(db, async (trx) => {
    const current = await readMembership(trx, membership.userId, groupId);

    if (await isResetRequired(trx, groupId, query)) {
      log.debug("The client must reload the snapshot of a group: its last entry cannot be caught up from.", {
        groupId,
        since: query.since,
      });

      return RESET_PAGE;
    }

    const entries = await readLogAfter(trx, groupId, { afterSeq: query.since, limit: query.limit + 1 });
    const { items: page, hasMore } = cutPage(entries, query.limit);
    const viewOf = await readViews(trx, current, page);

    log.debug("A page of the changes of a group is read.", {
      groupId,
      since: query.since,
      entries: page.length,
      hasMore,
    });

    return {
      changes: changesForClient(
        page.map((entry) => toChange(entry, viewOf(entry))),
        known,
      ),
      ...nextPointOf(page, query),
      hasMore,
      resetRequired: false,
    };
  });
}
