import type { Kysely } from "kysely";
import type { Database } from "../db/schema";
import type { GroupLogListener } from "../models/group-log";
import { listMemberIds } from "../repositories/membership-reads";
import { createLogger } from "../utils/logger";
import type { UserStreams } from "../utils/user-streams";

const log = createLogger("sync");

/** Writes the signal to every open stream of the members of the group and of the accounts that just left it. */
async function sendGroupSignal(
  db: Kysely<Database>,
  streams: UserStreams,
  groupId: string,
  seq: number,
  formerMemberIds: readonly string[],
): Promise<void> {
  const recipients = new Set([...(await listMemberIds(db, groupId)), ...formerMemberIds]);
  const targets = streams.streamsOf(recipients);

  await Promise.all(targets.map(async (target) => await target.send(groupId, seq)));
  log.debug("The change of a group is signalled.", {
    groupId,
    seq,
    streams: targets.length,
  });
}

/**
 * Builds the listener of the group logs that signals each change to the open streams of the members of the group.
 *
 * The members are read once the write is committed, so the signal reaches an account that just joined; a deleted
 * group keeps its memberships, so its former members hear of the deletion too. The signal is written in the
 * background: the listener returns at once and never throws, and a failure is only logged, since clients synchronize
 * without it.
 *
 * @param db - Database the members are read from.
 * @param streams - Open streams, by account.
 * @returns The listener, to call after the commit of each write of a group log.
 */
export function signalGroupChanges(db: Kysely<Database>, streams: UserStreams): GroupLogListener {
  return function signalGroupChange(groupId: string, lastSeq: number, formerMemberIds: readonly string[] = []): void {
    if (streams.isEmpty()) {
      return;
    }

    sendGroupSignal(db, streams, groupId, lastSeq, formerMemberIds).catch((error: unknown) => {
      log.error(`The change of the group ${groupId} could not be signalled.`, error);
    });
  };
}

/** Tells the listener `signal`, then the listener `configured`, that the log of a group moved on. */
export function bothListeners(signal: GroupLogListener, configured: GroupLogListener): GroupLogListener {
  return function announceToBoth(groupId: string, lastSeq: number, formerMemberIds?: readonly string[]): void {
    signal(groupId, lastSeq, formerMemberIds);
    configured(groupId, lastSeq, formerMemberIds);
  };
}
