import { APPLIED_MUTATION_RETENTION_DAYS, TOMBSTONE_RETENTION_DAYS } from "@spendid/shared";
import type { Kysely } from "kysely";
import type { Database } from "../db/schema";
import { writeTransaction } from "../db/transaction";
import { deleteAppliedMutationsBefore } from "../repositories/applied-mutations";
import { lockGroup } from "../repositories/change-log";
import { listGroupsWithExpensesDeletedBefore } from "../repositories/expense-reads";
import { deleteExpensesDeletedBefore } from "../repositories/expense-writes";
import { deleteGroupDeletedBefore, listGroupsDeletedBefore } from "../repositories/groups";
import { mapInSequence } from "../utils/sequence";
import { MS_PER_DAY } from "../utils/time";

/** What one purge removed. */
export type PurgeReport = {
  /** Groups deleted before the retention delay, removed with everything they held. */
  readonly groups: number;
  /** Expenses deleted before the retention delay, removed with their payers and shares. */
  readonly expenses: number;
  /** Stored results of mutations applied before their retention delay. */
  readonly appliedMutations: number;
};

function sum(counts: readonly number[]): number {
  return counts.reduce((total, count) => total + count, 0);
}

async function purgeDeletedGroups(db: Kysely<Database>, deletedBefore: number): Promise<number> {
  const groupIds = await listGroupsDeletedBefore(db, deletedBefore);
  const removed = await mapInSequence(groupIds, (groupId) =>
    writeTransaction(db, (trx) => deleteGroupDeletedBefore(trx, groupId, deletedBefore)),
  );

  return removed.filter(Boolean).length;
}

/** Removes the deleted expenses of each group in a transaction of its own, under its lock, as a write of the group. */
async function purgeDeletedExpenses(db: Kysely<Database>, deletedBefore: number): Promise<number> {
  const groupIds = await listGroupsWithExpensesDeletedBefore(db, deletedBefore);
  const removed = await mapInSequence(groupIds, (groupId) =>
    writeTransaction(db, async (trx) => {
      await lockGroup(trx, groupId);

      return await deleteExpensesDeletedBefore(trx, groupId, deletedBefore);
    }),
  );

  return sum(removed);
}

/**
 * Removes what the server keeps only for a while once its retention delay is over.
 *
 * Deleted groups go, with everything they hold, then the data of deleted expenses and the stored results of applied
 * mutations. It never removes a log row of a group that stays, nor raises its `min_valid_seq`: the deletion row of a
 * purged expense keeps its title and amount, and a client behind it catches up as it would before the purge, the
 * expense reading as gone. A deleted group goes away whole, its log included, and its former members no longer learn
 * that it was deleted. Running it again on the same data removes nothing more.
 *
 * @param db - Database to purge.
 * @param now - Current time, in milliseconds since the epoch, from which the retention delays count back.
 * @returns What was removed.
 */
export async function purgeExpiredData(db: Kysely<Database>, now: number): Promise<PurgeReport> {
  const tombstonesBefore = now - TOMBSTONE_RETENTION_DAYS * MS_PER_DAY;
  const groups = await purgeDeletedGroups(db, tombstonesBefore);
  const expenses = await purgeDeletedExpenses(db, tombstonesBefore);
  const appliedMutations = await deleteAppliedMutationsBefore(db, now - APPLIED_MUTATION_RETENTION_DAYS * MS_PER_DAY);

  return {
    groups,
    expenses,
    appliedMutations,
  };
}
