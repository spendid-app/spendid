import { EMPTY_GROUP_RETENTION_DAYS } from "@spendid/shared";
import type { Kysely } from "kysely";
import type { Database } from "../db/schema";
import { writeTransaction } from "../db/transaction";
import { lockGroupIfPresent } from "../repositories/change-log";
import { eraseGroup, isGroupEmptyBefore, listGroupsEmptyBefore } from "../repositories/empty-groups";
import { listGroupMediaKeys } from "../repositories/media-reads";
import type { MediaFiles } from "../storage/media-files";
import { createLogger } from "../utils/logger";
import { mapInSequence } from "../utils/sequence";
import { MS_PER_DAY } from "../utils/time";

const log = createLogger("jobs");

/** What the removal of empty groups works on. */
export type EmptyGroupsDependencies = {
  readonly db: Kysely<Database>;
  /** Files of the media, whose photos go with their group. */
  readonly files: Pick<MediaFiles, "remove">;
};

/**
 * Deletes one group for good if it is still without a member account since a time at the latest.
 *
 * The group is locked first and checked again under the lock, which a join takes too: a group that someone joined in
 * the meantime stays. The files of its photos go once the transaction is committed.
 *
 * @param dependencies - Database and media files.
 * @param groupId - Group to delete.
 * @param emptyBefore - Latest time at which it lost its last member, in milliseconds since the epoch.
 * @returns Whether the group was deleted.
 */
export async function deleteGroupIfEmpty(
  dependencies: EmptyGroupsDependencies,
  groupId: string,
  emptyBefore: number,
): Promise<boolean> {
  const fileKeys = await writeTransaction(dependencies.db, async (trx): Promise<string[] | undefined> => {
    if (!(await lockGroupIfPresent(trx, groupId)) || !(await isGroupEmptyBefore(trx, groupId, emptyBefore))) {
      return undefined;
    }

    const keys = await listGroupMediaKeys(trx, groupId);

    await eraseGroup(trx, groupId);

    return keys;
  });

  if (fileKeys === undefined) {
    log.debug("A group is kept: it is gone, or no longer empty for long enough.", { groupId });

    return false;
  }

  log.debug("A group left empty is deleted.", {
    groupId,
    files: fileKeys.length,
  });
  await dependencies.files.remove(fileKeys);

  return true;
}

/**
 * Deletes for good every group that has had no member account for longer than the retention delay.
 *
 * A group counts as empty from the departure of its last member, the last `membership` row of its log, or from its
 * creation when it never had one. A deleted group is left to the purge. Each group is deleted in a transaction of its
 * own (see {@link deleteGroupIfEmpty}); one that fails is logged and the others go on, then the job fails so that it
 * runs again later. Running it again finds nothing more to delete.
 *
 * @param dependencies - Database and media files.
 * @param now - Current time, in milliseconds since the epoch, from which the delay counts back.
 * @param signal - Aborted to stop between two groups; what is committed stays deleted.
 * @returns The number of groups deleted.
 * @throws {AggregateError} Once the other groups are deleted, when some could not be, with the error of each.
 * @throws The reason of the signal, once it is aborted.
 */
export async function deleteEmptyGroups(
  dependencies: EmptyGroupsDependencies,
  now: number,
  signal?: AbortSignal,
): Promise<number> {
  const emptyBefore = now - EMPTY_GROUP_RETENTION_DAYS * MS_PER_DAY;
  const groupIds = await listGroupsEmptyBefore(dependencies.db, emptyBefore);

  log.debug("The groups left empty past their retention are listed.", { groups: groupIds.length });
  const outcomes = await mapInSequence(groupIds, async (groupId) => {
    signal?.throwIfAborted();

    const [outcome] = await Promise.allSettled([deleteGroupIfEmpty(dependencies, groupId, emptyBefore)]);

    if (outcome.status === "rejected") {
      log.error(`The empty group ${groupId} could not be deleted.`, outcome.reason);
    }

    return outcome;
  });
  const errors = outcomes.flatMap((outcome): unknown[] => (outcome.status === "rejected" ? [outcome.reason] : []));

  if (errors.length > 0) {
    throw new AggregateError(errors, `The deletion of ${errors.length} empty group(s) failed, each failure logged.`);
  }

  return outcomes.filter((outcome) => outcome.status === "fulfilled" && outcome.value).length;
}
