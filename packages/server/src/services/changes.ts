import { z } from "@hono/zod-openapi";
import type { Kysely } from "kysely";
import type { Database } from "../db/schema";
import { readTransaction } from "../db/transaction";
import type { Change, ChangesPage, ChangesQuery } from "../models/changes";
import type { KnownValues } from "../models/client-version";
import type { GroupMembership } from "../models/memberships";
import { readLogAfter } from "../repositories/change-log-reads";
import type { LoggedChange } from "../repositories/change-log-reads";
import { createLogger } from "../utils/logger";
import { cutPage } from "../utils/pagination";
import { EVERY_VALUE, changesForClient } from "./client-compatibility";
import { readEntityStates } from "./entity-states";
import type { EntityState } from "./entity-states";
import { readMembership } from "./membership-access";
import { isResetRequired } from "./restore-detection";

const log = createLogger("sync");

/** Summary of a log row, the JSON object its service wrote. */
const summarySchema = z.record(z.string(), z.unknown());

/** Page that sends the client back to the snapshot: no entry, and nothing to catch up from. */
const RESET_PAGE: ChangesPage = {
  changes: [],
  nextSeq: 0,
  hasMore: false,
  resetRequired: true,
};

function toChange(entry: LoggedChange, state: EntityState): Change {
  return {
    seq: entry.seq,
    entryId: entry.entryId,
    entity: entry.entity,
    entityId: entry.entityId,
    op: entry.op,
    rev: state.rev,
    data: state.data,
    summary: summarySchema.parse(JSON.parse(entry.summary)),
    actorUserId: entry.actorUserId,
    at: new Date(entry.createdAt).toISOString(),
  };
}

/**
 * Reads one page of the log of a group after the last entry a client applied, with the current state of each entity.
 *
 * The membership of the caller, the page, its states and the check of the client's last entry are read in one read
 * transaction, so that a write committed meanwhile shows in none of them or in all of them: a member removed or a
 * group deleted since the membership check of the route reads nothing. Each entry carries the state of its entity at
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

    const entries = await readLogAfter(trx, groupId, {
      afterSeq: query.since,
      limit: query.limit + 1,
    });
    const { items: page, hasMore } = cutPage(entries, query.limit);
    const stateOf = await readEntityStates(trx, current, page);

    log.debug("A page of the changes of a group is read.", {
      groupId,
      since: query.since,
      entries: page.length,
      hasMore,
    });

    return {
      changes: changesForClient(
        page.map((entry) => toChange(entry, stateOf(entry))),
        known,
      ),
      nextSeq: page.at(-1)?.seq ?? query.since,
      hasMore,
      resetRequired: false,
    };
  });
}
