import type { Transaction } from "kysely";
import type { Database } from "../db/schema";
import type { AppliedGroupUpdate, GroupChanges } from "../models/groups";
import { appendLogEntry } from "../repositories/change-log";
import { hasLogRowAbout } from "../repositories/change-log-reads";
import { hasAnyExpense } from "../repositories/expense-reads";
import { readGroupSettings, writeGroupSettings } from "../repositories/groups";
import type { GroupSettings } from "../repositories/groups";
import { MutationRejection } from "../utils/errors";
import { logEntry } from "./log-entries";
import type { LogContext } from "./log-entries";

type ChangedField = keyof GroupChanges;

function applyChanges(current: GroupSettings, changes: GroupChanges): GroupSettings {
  return {
    title: changes.title ?? current.title,
    description: changes.description === undefined ? current.description : changes.description,
    icon: changes.icon === undefined ? current.icon : changes.icon,
    currency: changes.currencyCode ?? current.currency,
    rev: current.rev + 1,
  };
}

function changedFields(current: GroupSettings, next: GroupSettings): ChangedField[] {
  const fields: readonly (readonly [ChangedField, boolean])[] = [
    ["title", next.title !== current.title],
    ["description", next.description !== current.description],
    ["icon", next.icon !== current.icon],
    ["currencyCode", next.currency !== current.currency],
  ];

  return fields.filter(([, changed]) => changed).map(([field]) => field);
}

/**
 * Tells whether a group has ever had an expense, deleted ones included, even once the purge removed them.
 *
 * The log, kept in full, is read only when the group has no expense row left, and stops at its first expense row.
 */
async function hasEverHadExpense(trx: Transaction<Database>, groupId: string): Promise<boolean> {
  return (await hasAnyExpense(trx, groupId)) || (await hasLogRowAbout(trx, groupId, "expense"));
}

/**
 * Applies a `group.update`: changes the settings of a group, raises its revision and writes its log row.
 *
 * The currency changes only while the group has never had an expense, deleted and purged ones included: an expense
 * entered in the old currency, or its summary in the activity feed, must never be read in the new one. Sending the
 * current currency again is not a change.
 *
 * @param trx - Transaction, or savepoint, of the mutation; the caller holds the group lock.
 * @param groupId - Group to change.
 * @param changes - Validated settings to change.
 * @param context - Account behind the mutation, and time of the change.
 * @returns The new revision and the number of the log row.
 * @throws {MutationRejection} `currency_locked` when the currency changes while the group has an expense.
 * @throws {Error} The group does not exist.
 */
export async function applyGroupUpdate(
  trx: Transaction<Database>,
  groupId: string,
  changes: GroupChanges,
  context: LogContext,
): Promise<AppliedGroupUpdate> {
  const current = await readGroupSettings(trx, groupId);

  if (current === undefined) {
    throw new Error(`The group ${groupId} does not exist.`);
  }

  const next = applyChanges(current, changes);

  if (next.currency !== current.currency && (await hasEverHadExpense(trx, groupId))) {
    throw new MutationRejection("currency_locked", "The currency of a group that has an expense cannot change.");
  }

  await writeGroupSettings(trx, groupId, next);

  const { seq } = await appendLogEntry(
    trx,
    groupId,
    logEntry("group", groupId, "upsert", context, { fields: changedFields(current, next) }),
  );

  return {
    rev: next.rev,
    seq,
  };
}
