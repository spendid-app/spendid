import type { Kysely } from "kysely";
import type { Database, Executor } from "../db/schema";
import { readTransaction } from "../db/transaction";
import type { KnownValues } from "../models/client-version";
import type { Group } from "../models/groups";
import type { GroupMembership } from "../models/memberships";
import { formatSnapshotCursor, parseSnapshotCursor } from "../models/snapshot";
import type { SnapshotCursor, SnapshotPage, SnapshotQuery } from "../models/snapshot";
import { findEntryId, readLogPosition } from "../repositories/change-log-reads";
import { findMemberGroup } from "../repositories/member-groups";
import { ApiError } from "../utils/errors";
import { createLogger } from "../utils/logger";
import { EVERY_VALUE, snapshotForClient } from "./client-compatibility";
import { readMembership } from "./membership-access";
import { readSnapshotRows } from "./snapshot-sections";

const log = createLogger("sync");

/** Number of the last entry of a group log and its identifier, which a client catches up from after the snapshot. */
type LogHead = Pick<SnapshotPage, "seq" | "entryId">;

/** Rows read to tell whether a page that is full is the last one. */
const NEXT_ROW_PROBE = 1;

function groupNotFound(): ApiError {
  return new ApiError("not_found", "The group does not exist or is not shared with this account.");
}

async function readLogHead(executor: Executor, groupId: string): Promise<LogHead> {
  const position = await readLogPosition(executor, groupId);

  if (position === undefined) {
    throw groupNotFound();
  }

  return {
    seq: position.lastSeq,
    entryId: position.lastSeq === 0 ? null : ((await findEntryId(executor, groupId, position.lastSeq)) ?? null),
  };
}

async function readFirstPageGroup(executor: Executor, membership: GroupMembership): Promise<Group> {
  const group = await findMemberGroup(executor, membership.group.id, membership.userId);

  if (group === undefined) {
    throw groupNotFound();
  }

  return group;
}

/** Tells whether a row of the snapshot follows the last row of a page. */
async function hasRowAfter(executor: Executor, groupId: string, last: SnapshotCursor): Promise<boolean> {
  const { count } = await readSnapshotRows(executor, groupId, last, NEXT_ROW_PROBE);

  return count > 0;
}

/**
 * Reads one page of the full state of a group as one of its members sees it.
 *
 * The membership of the caller, the page, its `seq` and its `entryId` are read in one read transaction: its rows are
 * never older than its `seq`, and a member removed or a group deleted since the membership check of the route reads
 * nothing. Later pages are read later: a client keeps the `seq` and the `entryId` of the first page, then catches up
 * through the changes after that `seq`, which bring again any row written meanwhile.
 *
 * @param membership - Member who reads the snapshot, whose group is read.
 * @param query - Cursor of the previous page, and the number of rows of the page at most.
 * @param known - Values that the app that reads knows; every value by default.
 * @returns The page, with the group on the first page only and the cursor of the next page, `null` on the last one.
 * @throws {ApiError} `not_found` when the caller is no longer a member or the group no longer exists,
 *   `group_deleted` when the group was deleted.
 */
export async function readSnapshotPage(
  db: Kysely<Database>,
  membership: GroupMembership,
  query: SnapshotQuery,
  known: KnownValues = EVERY_VALUE,
): Promise<SnapshotPage> {
  const groupId = membership.group.id;
  const start = query.cursor === undefined ? undefined : parseSnapshotCursor(query.cursor);

  return await readTransaction(db, async (trx) => {
    const current = await readMembership(trx, membership.userId, groupId);
    const head = await readLogHead(trx, groupId);
    const group = start === undefined ? await readFirstPageGroup(trx, current) : undefined;
    const { rows, last, count } = await readSnapshotRows(trx, groupId, start, query.limit);
    const full = count === query.limit && last !== undefined;
    const nextCursor = full && (await hasRowAfter(trx, groupId, last)) ? formatSnapshotCursor(last) : null;

    log.debug("A page of the snapshot of a group is read.", {
      groupId,
      seq: head.seq,
      firstPage: start === undefined,
      rows: count,
      lastPage: nextCursor === null,
    });

    return snapshotForClient(
      {
        ...head,
        ...(group === undefined ? {} : { group }),
        ...rows,
        nextCursor,
      },
      known,
    );
  });
}
