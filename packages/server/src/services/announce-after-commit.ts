import type { GroupLogListener } from "../models/group-log";
import type { ScopedLogger } from "../utils/logger";

/**
 * Tells the listener of the group logs that a committed write added to the log of a group.
 *
 * The error of the listener is logged and goes no further: the write is committed, so it must not fail.
 *
 * @param logger - Logger of the caller, which gets the error of the listener.
 * @param listener - Listener of the group logs.
 * @param groupId - Group whose log advanced.
 * @param lastSeq - Number of the last row written; `undefined` when the write added none, which announces nothing.
 * @param formerMemberIds - Accounts that the write took out of the group and that must hear of it.
 * @param committed - What was committed, to finish the sentence of the logged error: "the write was committed".
 */
export function announceAfterCommit(
  logger: ScopedLogger,
  listener: GroupLogListener,
  groupId: string,
  lastSeq: number | undefined,
  formerMemberIds: readonly string[],
  committed: string,
): void {
  if (lastSeq === undefined) {
    return;
  }

  try {
    listener(groupId, lastSeq, formerMemberIds);
  } catch (error) {
    logger.error(`The listener of the log of the group ${groupId} failed after ${committed}.`, error);
  }
}
