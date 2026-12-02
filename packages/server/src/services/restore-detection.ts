import type { Executor } from "../db/schema";
import type { ChangesQuery } from "../models/changes";
import { findEntryId, readLogPosition } from "../repositories/change-log-reads";
import { ApiError } from "../utils/errors";

/** Last log entry a client applied: its number, and its identifier when the number is not 0. */
export type CatchUpPoint = Pick<ChangesQuery, "since" | "sinceEntryId">;

/**
 * Tells whether a client must reload the snapshot of a group instead of catching up from its last entry.
 *
 * A client that holds nothing (`since` 0) can always catch up. Otherwise it must reload when its number is below the
 * oldest one the log can be read from, when the log has no entry at its number (a log restored from a backup that ends
 * before it), or when the entry there has another identifier than the one it holds (writes on top of a restored log
 * took its number again). A client that sends no identifier with a number cannot be checked, and must reload too.
 *
 * @param executor - Read transaction that also reads the page, so that both see the same log.
 * @param groupId - Group the client catches up with.
 * @param point - Last entry the client applied.
 * @returns Whether the client must reload the snapshot.
 * @throws {ApiError} `not_found` when the group no longer exists.
 */
export async function isResetRequired(executor: Executor, groupId: string, point: CatchUpPoint): Promise<boolean> {
  if (point.since === 0) {
    return false;
  }

  const position = await readLogPosition(executor, groupId);

  if (position === undefined) {
    throw new ApiError("not_found", "The group does not exist or is not shared with this account.");
  }

  if (point.since < position.minValidSeq) {
    return true;
  }

  const entryId = await findEntryId(executor, groupId, point.since);

  return entryId === undefined || entryId !== point.sinceEntryId;
}
