import { APPLIED_MUTATION_RETENTION_DAYS, TOMBSTONE_RETENTION_DAYS } from "@spendid/shared";
import type { Kysely, Transaction } from "kysely";
import type { Database } from "../db/schema";
import { writeTransaction } from "../db/transaction";
import { deleteAppliedMutationsBefore } from "../repositories/applied-mutations";
import { lockGroup } from "../repositories/change-log";
import { listGroupsWithExpensesDeletedBefore } from "../repositories/expense-reads";
import { deleteExpensesDeletedBefore } from "../repositories/expense-writes";
import { deleteGroupDeletedBefore, listGroupsDeletedBefore } from "../repositories/groups";
import { listGroupMediaKeys } from "../repositories/media-reads";
import { deleteMediaOfExpenses } from "../repositories/media-writes";
import type { MediaFiles } from "../storage/media-files";
import { chunksOf, mapInSequence } from "../utils/sequence";
import { MS_PER_DAY } from "../utils/time";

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

/** Expenses removed from one group, and the files that their photos leave behind. */
type PurgedExpenses = {
  readonly expenses: number;
  readonly fileKeys: readonly string[];
};

function sum(counts: readonly number[]): number {
  return counts.reduce((total, count) => total + count, 0);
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
    return false;
  }

  await dependencies.files.remove(fileKeys);

  return true;
}

async function purgeDeletedGroups(dependencies: PurgeDependencies, deletedBefore: number): Promise<number> {
  const groupIds = await listGroupsDeletedBefore(dependencies.db, deletedBefore);
  const removed = await mapInSequence(groupIds, (groupId) => purgeDeletedGroup(dependencies, groupId, deletedBefore));

  return removed.filter(Boolean).length;
}

/** Removes the deleted expenses of a group and the rows of their photos, in the transaction of the caller. */
async function deleteExpensesWithPhotos(
  trx: Transaction<Database>,
  groupId: string,
  deletedBefore: number,
): Promise<PurgedExpenses> {
  await lockGroup(trx, groupId);

  const expenseIds = await deleteExpensesDeletedBefore(trx, groupId, deletedBefore);
  const fileKeys = await mapInSequence(chunksOf(expenseIds, EXPENSES_PER_MEDIA_DELETION), (chunk) =>
    deleteMediaOfExpenses(trx, groupId, chunk),
  );

  return {
    expenses: expenseIds.length,
    fileKeys: fileKeys.flat(),
  };
}

/** Removes the deleted expenses of each group in a transaction of its own, as a write of the group, then their files. */
async function purgeDeletedExpenses(dependencies: PurgeDependencies, deletedBefore: number): Promise<number> {
  const { db, files } = dependencies;
  const groupIds = await listGroupsWithExpensesDeletedBefore(db, deletedBefore);
  const removed = await mapInSequence(groupIds, async (groupId) => {
    const { expenses, fileKeys } = await writeTransaction(db, (trx) =>
      deleteExpensesWithPhotos(trx, groupId, deletedBefore),
    );

    await files.remove(fileKeys);

    return expenses;
  });

  return sum(removed);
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
 * The files of the photos go once the transaction that removes their rows is committed, so no row ever points to a
 * missing file. A server that stops in between leaves files that nothing references.
 *
 * @param dependencies - Database to purge, and the files of its media.
 * @param now - Current time, in milliseconds since the epoch, from which the retention delays count back.
 * @returns What was removed.
 */
export async function purgeExpiredData(dependencies: PurgeDependencies, now: number): Promise<PurgeReport> {
  const tombstonesBefore = now - TOMBSTONE_RETENTION_DAYS * MS_PER_DAY;
  const groups = await purgeDeletedGroups(dependencies, tombstonesBefore);
  const expenses = await purgeDeletedExpenses(dependencies, tombstonesBefore);
  const appliedMutations = await deleteAppliedMutationsBefore(
    dependencies.db,
    now - APPLIED_MUTATION_RETENTION_DAYS * MS_PER_DAY,
  );

  return {
    groups,
    expenses,
    appliedMutations,
  };
}
