import { APPLIED_MUTATION_RETENTION_DAYS, TOMBSTONE_RETENTION_DAYS } from "@spendid/shared";
import type { Kysely, Transaction } from "kysely";
import type { Database } from "../db/schema";
import { writeTransaction } from "../db/transaction";
import { deleteAppliedMutationsBefore } from "../repositories/applied-mutations";
import { lockGroup, lockGroupIfPresent } from "../repositories/change-log";
import { listGroupsWithExpensesDeletedBefore } from "../repositories/expense-reads";
import { deleteExpensesDeletedBefore } from "../repositories/expense-writes";
import { deleteGroupDeletedBefore, listGroupsDeletedBefore } from "../repositories/groups";
import { listGroupMediaKeys } from "../repositories/media-reads";
import { deleteMediaOfExpenses } from "../repositories/media-writes";
import type { MediaFiles } from "../storage/media-files";
import { createLogger } from "../utils/logger";
import { chunksOf, mapInSequence } from "../utils/sequence";
import { MS_PER_DAY } from "../utils/time";

const log = createLogger("jobs");

/** What a purge works on. */
export type PurgeDependencies = {
  readonly db: Kysely<Database>;
  /** Files of the media, whose photos go with the expenses and the groups they belong to. */
  readonly files: Pick<MediaFiles, "remove">;
};

/** What one purge removed. */
export type PurgeReport = {
  /** Groups deleted before the retention delay, removed with everything they held. */
  readonly groups: number;
  /** Expenses deleted before the retention delay, removed with their payers and shares. */
  readonly expenses: number;
  /** Stored results of mutations applied before their retention delay. */
  readonly appliedMutations: number;
};

/** Expenses whose photos one query deletes at most, well below the parameters a PostgreSQL query may bind. */
const EXPENSES_PER_MEDIA_DELETION = 10_000;

/** What one step of the purge did over its groups: what it did to each, and why each of the others failed. */
type GroupsPurge<Result> = {
  readonly results: readonly Result[];
  readonly errors: readonly unknown[];
};

/** Expenses removed from one group, and the files that their photos leave behind. */
type PurgedExpenses = {
  readonly expenses: number;
  readonly fileKeys: readonly string[];
};

function sum(counts: readonly number[]): number {
  return counts.reduce((total, count) => total + count, 0);
}

/**
 * Purges each group in turn: one that fails is logged and does not keep the others from theirs.
 *
 * @param groupIds - Groups to purge, one after the other.
 * @param purgeGroup - Purge of one group, which commits on its own.
 * @param signal - Checked before each group: once aborted, no other group is purged.
 * @throws The reason of the signal, once it is aborted.
 */
async function purgeEachGroup<Result>(
  groupIds: readonly string[],
  purgeGroup: (groupId: string) => Promise<Result>,
  signal: AbortSignal | undefined,
): Promise<GroupsPurge<Result>> {
  const outcomes = await mapInSequence(groupIds, async (groupId) => {
    signal?.throwIfAborted();

    const [outcome] = await Promise.allSettled([purgeGroup(groupId)]);

    if (outcome.status === "rejected") {
      log.error(`The purge could not remove the data of the group ${groupId}.`, outcome.reason);
    }

    return outcome;
  });

  return {
    results: outcomes.flatMap((outcome) => (outcome.status === "fulfilled" ? [outcome.value] : [])),
    errors: outcomes.flatMap((outcome): unknown[] => (outcome.status === "rejected" ? [outcome.reason] : [])),
  };
}

/**
 * Removes one deleted group, then the files of its photos, whose rows go with the group.
 *
 * The keys are read under the group lock, so they are those of the rows that the deletion takes.
 *
 * @returns Whether the group was removed.
 */
async function purgeDeletedGroup(
  dependencies: PurgeDependencies,
  groupId: string,
  deletedBefore: number,
): Promise<boolean> {
  const fileKeys = await writeTransaction(dependencies.db, async (trx) => {
    await lockGroup(trx, groupId);

    const keys = await listGroupMediaKeys(trx, groupId);

    return (await deleteGroupDeletedBefore(trx, groupId, deletedBefore)) ? keys : undefined;
  });

  if (fileKeys === undefined) {
    log.debug("A deleted group is kept: it is gone or was deleted too recently.", { groupId });

    return false;
  }

  log.debug("A deleted group is purged.", {
    groupId,
    files: fileKeys.length,
  });
  await dependencies.files.remove(fileKeys);

  return true;
}

async function purgeDeletedGroups(
  dependencies: PurgeDependencies,
  deletedBefore: number,
  signal: AbortSignal | undefined,
): Promise<GroupsPurge<boolean>> {
  const groupIds = await listGroupsDeletedBefore(dependencies.db, deletedBefore);

  log.debug("The purge lists the groups deleted past their retention.", { groups: groupIds.length });

  return await purgeEachGroup(groupIds, (groupId) => purgeDeletedGroup(dependencies, groupId, deletedBefore), signal);
}

/**
 * Removes the deleted expenses of a group and the rows of their photos, in the transaction of the caller.
 *
 * A group erased since it was listed, by the deletion of empty groups, took its expenses with it: nothing is left.
 */
async function deleteExpensesWithPhotos(
  trx: Transaction<Database>,
  groupId: string,
  deletedBefore: number,
): Promise<PurgedExpenses> {
  if (!(await lockGroupIfPresent(trx, groupId))) {
    return {
      expenses: 0,
      fileKeys: [],
    };
  }

  const expenseIds = await deleteExpensesDeletedBefore(trx, groupId, deletedBefore);
  const fileKeys = await mapInSequence(chunksOf(expenseIds, EXPENSES_PER_MEDIA_DELETION), (chunk) =>
    deleteMediaOfExpenses(trx, groupId, chunk),
  );

  return {
    expenses: expenseIds.length,
    fileKeys: fileKeys.flat(),
  };
}

/** Removes the deleted expenses of each group in a transaction of its own, as a write of that group, then the files. */
async function purgeDeletedExpenses(
  dependencies: PurgeDependencies,
  deletedBefore: number,
  signal: AbortSignal | undefined,
): Promise<GroupsPurge<number>> {
  const { db, files } = dependencies;
  const groupIds = await listGroupsWithExpensesDeletedBefore(db, deletedBefore);

  log.debug("The purge lists the groups with expenses deleted past their retention.", { groups: groupIds.length });

  async function purgeExpensesOf(groupId: string): Promise<number> {
    const { expenses, fileKeys } = await writeTransaction(db, (trx) =>
      deleteExpensesWithPhotos(trx, groupId, deletedBefore),
    );

    log.debug("The deleted expenses of a group are purged.", {
      groupId,
      expenses,
      files: fileKeys.length,
    });
    await files.remove(fileKeys);

    return expenses;
  }

  return await purgeEachGroup(groupIds, purgeExpensesOf, signal);
}

/**
 * Removes what the server keeps only for a while once its retention delay is over.
 *
 * Deleted groups go, with everything they hold, then the data of deleted expenses, their photos included, and the
 * stored results of applied mutations. It never removes a log row of a group that stays, nor raises its
 * `min_valid_seq`: the deletion row of a purged expense keeps its title and amount, and a client behind it catches up
 * as it would before the purge, the expense reading as gone. A deleted group goes away whole, its log included, and
 * its former members no longer learn that it was deleted. Running it again on the same data removes nothing more.
 *
 * Each group is purged on its own: one that fails is logged and the purge goes on with the others and the results,
 * then fails, so that it runs again later.
 *
 * The files of the photos go once the transaction that removes their rows is committed, so no row ever points to a
 * missing file. A server that stops in between leaves files that nothing references.
 *
 * @param dependencies - Database to purge, and the files of its media.
 * @param now - Current time, in milliseconds since the epoch, from which the retention delays count back.
 * @param signal - Aborted to stop the purge between two groups; what is committed stays purged.
 * @returns What was removed.
 * @throws {AggregateError} Once everything else is purged, when some groups could not be, with the error of each.
 * @throws The reason of the signal, once it is aborted.
 */
export async function purgeExpiredData(
  dependencies: PurgeDependencies,
  now: number,
  signal?: AbortSignal,
): Promise<PurgeReport> {
  const tombstonesBefore = now - TOMBSTONE_RETENTION_DAYS * MS_PER_DAY;
  const groups = await purgeDeletedGroups(dependencies, tombstonesBefore, signal);
  const expenses = await purgeDeletedExpenses(dependencies, tombstonesBefore, signal);

  signal?.throwIfAborted();

  const appliedMutations = await deleteAppliedMutationsBefore(
    dependencies.db,
    now - APPLIED_MUTATION_RETENTION_DAYS * MS_PER_DAY,
  );

  const errors = [...groups.errors, ...expenses.errors];

  if (errors.length > 0) {
    throw new AggregateError(errors, `The purge failed ${errors.length} time(s), each failure logged with its group.`);
  }

  return {
    groups: groups.results.filter(Boolean).length,
    expenses: sum(expenses.results),
    appliedMutations,
  };
}
