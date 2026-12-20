import { EMPTY_GROUP_RETENTION_DAYS } from "@spendid/shared";
import type { Kysely, Transaction } from "kysely";
import type { Database } from "../../db/schema";
import { eraseGroup, isGroupEmptyBefore, listGroupsEmptyBefore } from "../../repositories/empty-groups";
import type { MediaFiles } from "../../storage/media-files";
import { createLogger } from "../../utils/logger";
import { countTrue } from "../../utils/sequence";
import { settleEach, throwIfAny } from "../../utils/settle";
import { MS_PER_DAY } from "../../utils/time";
import { eraseGroupIfEligible } from "../groups/group-erasure";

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
 * It is checked again under its lock, which a join takes too: a group that someone joined in the meantime stays.
 *
 * @param emptyBefore - Latest time at which it lost its last member, in milliseconds since the epoch.
 */
export async function deleteGroupIfEmpty(
  dependencies: EmptyGroupsDependencies,
  groupId: string,
  emptyBefore: number,
): Promise<boolean> {
  async function eraseIfStillEmpty(trx: Transaction<Database>): Promise<boolean> {
    if (!(await isGroupEmptyBefore(trx, groupId, emptyBefore))) {
      return false;
    }

    await eraseGroup(trx, groupId);

    return true;
  }

  return await eraseGroupIfEligible(dependencies, groupId, {
    eraseIfEligible: eraseIfStillEmpty,
    keptMessage: "A group is kept: it is gone, or no longer empty for long enough.",
    erasedMessage: "A group left empty is deleted.",
  });
}

/**
 * Deletes for good every group that has had no member account for longer than the retention delay.
 *
 * A group counts as empty from the departure of its last member, the last `membership` row of its log, or from its
 * creation when it never had one. A deleted group is left to the purge. Each group is deleted in a transaction of its
 * own (see {@link deleteGroupIfEmpty}); one that fails is logged and the others go on, then the job fails so that it
 * runs again later. Running it again finds nothing more to delete.
 *
 * @param now - Current time, in milliseconds since the epoch, from which the delay counts back.
 * @param signal - Aborted to stop between two groups; what is committed stays deleted.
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
  const { results, errors } = await settleEach(
    groupIds,
    (groupId) => deleteGroupIfEmpty(dependencies, groupId, emptyBefore),
    (groupId) => `The empty group ${groupId} could not be deleted.`,
    signal,
  );

  throwIfAny(errors, (count) => `The deletion of ${count} empty group(s) failed, each failure logged.`);

  return countTrue(results);
}
