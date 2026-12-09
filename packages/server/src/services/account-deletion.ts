import { ACCOUNT_DELETION_DELAY_DAYS } from "@spendid/shared";
import type { Kysely, Transaction } from "kysely";
import type { Database } from "../db/schema";
import { writeTransaction } from "../db/transaction";
import type { GroupLogListener } from "../models/group-log";
import { lockGroupIfPresent } from "../repositories/change-log";
import type { LogEntry } from "../repositories/change-log";
import { clearExpenseAuthor } from "../repositories/expense-writes";
import { findMemberLink, findOldestOtherMember, listGroupIdsOfMember } from "../repositories/membership-reads";
import { deleteMembership, setMemberRole } from "../repositories/membership-writes";
import {
  deleteAccount,
  isDeletionDue,
  listAccountsDueForDeletion,
  lockAccount,
  readProfile,
} from "../repositories/users";
import type { MediaFiles } from "../storage/media-files";
import { createLogger } from "../utils/logger";
import { mapInSequence } from "../utils/sequence";
import { MS_PER_DAY } from "../utils/time";
import { appendLogEntries, logEntry } from "./log-entries";
import type { LogContext } from "./log-entries";

const log = createLogger("jobs");

/** Tells the listener that the deletion added to the log of a group; its error is logged, as the deletion is committed. */
function announceLogAdvance(listener: GroupLogListener, groupId: string, lastSeq: number | undefined): void {
  if (lastSeq === undefined) {
    return;
  }

  try {
    listener(groupId, lastSeq, []);
  } catch (error) {
    log.error(`The listener of the log of the group ${groupId} failed after the account was deleted.`, error);
  }
}

/** What the deletion of accounts works on. */
export type AccountDeletionDependencies = {
  readonly db: Kysely<Database>;
  /** Files of the media, where the profile photo of a deleted account is removed. */
  readonly files: Pick<MediaFiles, "remove">;
  /** Told after the commit, for each group that an account was unlinked from. */
  readonly onGroupLogAdvanced: GroupLogListener;
};

/** What the deletion of one account committed, to announce and clean up once the transaction is over. */
type DeletedAccount = {
  /** Last log number written in each group that the account was unlinked from. */
  readonly logAdvances: readonly (readonly [string, number | undefined])[];
  /** Key of the file of its profile photo, `null` without one. */
  readonly avatarKey: string | null;
};

/**
 * Locks groups one after the other, in the order given, and keeps those that still exist.
 *
 * @param groupIds - Groups to lock, in the order of their identifiers.
 * @returns The groups now locked, in the same order.
 */
async function lockPresentGroups(trx: Transaction<Database>, groupIds: readonly string[]): Promise<string[]> {
  const present = await mapInSequence(groupIds, async (groupId) => await lockGroupIfPresent(trx, groupId));

  return groupIds.filter((_, index) => present[index]);
}

/** Passes ownership to the member who joined first, if any, and returns the log row of that change. */
async function passOwnership(
  trx: Transaction<Database>,
  groupId: string,
  formerOwnerId: string,
  context: LogContext,
): Promise<LogEntry[]> {
  const heir = await findOldestOtherMember(trx, groupId, formerOwnerId);

  if (heir === undefined) {
    return [];
  }

  await setMemberRole(trx, groupId, heir.userId, "owner");

  return [
    logEntry("membership", heir.userId, "upsert", context, {
      participantId: heir.participantId,
      role: "owner",
    }),
  ];
}

/**
 * Unlinks a deleted account from its participant in one locked group, within the transaction of the caller.
 *
 * The participant keeps its name and its state, so that the balances and the activity do not change. When the account
 * was the owner, ownership passes to the member who joined first, the smaller account identifier first among those
 * who joined at the same time. The membership of the account is then removed, and the log gets the rows of a job.
 *
 * @param trx - Write transaction of the caller, which holds the lock of the group.
 * @param groupId - Group of the account.
 * @param userId - Deleted account.
 * @param now - Time of the deletion, in milliseconds since the epoch.
 * @returns The last log number written, or `undefined` when the account is no longer a member of the group.
 */
async function unlinkMember(
  trx: Transaction<Database>,
  groupId: string,
  userId: string,
  now: number,
): Promise<number | undefined> {
  const context: LogContext = {
    actorUserId: null,
    now,
  };
  const link = await findMemberLink(trx, groupId, userId);

  if (link === undefined) {
    return undefined;
  }

  const ownership = link.role === "owner" ? await passOwnership(trx, groupId, userId, context) : [];

  await deleteMembership(trx, groupId, userId);

  return await appendLogEntries(trx, groupId, [
    ...ownership,
    logEntry("membership", userId, "delete", context, { participantId: link.participantId }),
  ]);
}

/**
 * Deletes one account if its deletion is still due, in one transaction.
 *
 * The account row is locked first and the request checked again under that lock, which a sign-in takes to cancel
 * it: an account that signed in again in the meantime is left alone. The groups of the account are then locked in
 * the order of their identifiers, so that two such transactions never wait on each other, the account is unlinked
 * from its participant in each of them, the expenses it created forget it in every group, those it left included,
 * without a new revision or a log row, and it is deleted with everything that cascades from it. A deleted group that
 * the purge erased once listed is passed over: its membership went with it. The other members hear of the change, and
 * the file of the profile photo goes, once the transaction is committed.
 *
 * @param dependencies - Database, media files and listener of the group logs.
 * @param userId - Account to delete.
 * @param requestedBefore - Latest time of a request that is due, in milliseconds since the epoch.
 * @param now - Time of the deletion, in milliseconds since the epoch.
 * @returns Whether the account was deleted.
 */
export async function deleteAccountIfDue(
  dependencies: AccountDeletionDependencies,
  userId: string,
  requestedBefore: number,
  now: number,
): Promise<boolean> {
  const deleted = await writeTransaction(dependencies.db, async (trx): Promise<DeletedAccount | undefined> => {
    await lockAccount(trx, userId);

    if (!(await isDeletionDue(trx, userId, requestedBefore))) {
      return undefined;
    }

    const groupIds = await lockPresentGroups(trx, await listGroupIdsOfMember(trx, userId));

    const logAdvances = await mapInSequence(
      groupIds,
      async (groupId) => [groupId, await unlinkMember(trx, groupId, userId, now)] as const,
    );
    const avatarKey = (await readProfile(trx, userId))?.avatarKey ?? null;

    await clearExpenseAuthor(trx, userId);
    await deleteAccount(trx, userId);

    return {
      logAdvances,
      avatarKey,
    };
  });

  if (deleted === undefined) {
    log.debug("An account is kept: its deletion is no longer due.", { userId });

    return false;
  }

  log.debug("An account is deleted, and unlinked from its participants.", {
    userId,
    groups: deleted.logAdvances.length,
    avatar: deleted.avatarKey !== null,
  });

  for (const [groupId, lastSeq] of deleted.logAdvances) {
    announceLogAdvance(dependencies.onGroupLogAdvanced, groupId, lastSeq);
  }

  await dependencies.files.remove(deleted.avatarKey === null ? [] : [deleted.avatarKey]);

  return true;
}

/**
 * Deletes every account whose deletion was requested more than the retention delay ago.
 *
 * Each account is deleted in a transaction of its own (see {@link deleteAccountIfDue}); one that fails is logged and
 * the others go on, then the job fails so that it runs again later. An account is deleted once: running it again
 * finds nothing more to delete, and an account that signed in again is never deleted.
 *
 * @param dependencies - Database, media files and listener of the group logs.
 * @param now - Current time, in milliseconds since the epoch, from which the delay counts back.
 * @param signal - Aborted to stop between two accounts; what is committed stays deleted.
 * @returns The number of accounts deleted.
 * @throws {AggregateError} Once the other accounts are deleted, when some could not be, with the error of each.
 * @throws The reason of the signal, once it is aborted.
 */
export async function deleteDueAccounts(
  dependencies: AccountDeletionDependencies,
  now: number,
  signal?: AbortSignal,
): Promise<number> {
  const requestedBefore = now - ACCOUNT_DELETION_DELAY_DAYS * MS_PER_DAY;
  const userIds = await listAccountsDueForDeletion(dependencies.db, requestedBefore);

  log.debug("The accounts whose deletion is due are listed.", { accounts: userIds.length });
  const outcomes = await mapInSequence(userIds, async (userId) => {
    signal?.throwIfAborted();

    const [outcome] = await Promise.allSettled([deleteAccountIfDue(dependencies, userId, requestedBefore, now)]);

    if (outcome.status === "rejected") {
      log.error(`The account ${userId} could not be deleted.`, outcome.reason);
    }

    return outcome;
  });
  const errors = outcomes.flatMap((outcome): unknown[] => (outcome.status === "rejected" ? [outcome.reason] : []));

  if (errors.length > 0) {
    throw new AggregateError(errors, `The deletion of ${errors.length} account(s) failed, each failure logged.`);
  }

  return outcomes.filter((outcome) => outcome.status === "fulfilled" && outcome.value).length;
}
