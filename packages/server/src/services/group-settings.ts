import type { Transaction } from "kysely";
import type { Database } from "../db/schema";
import type { GroupUpdateMutation } from "../models/groups";
import { appendLogEntry } from "../repositories/change-log";
import { hasAnyExpense } from "../repositories/expenses";
import { readGroupSettings, writeGroupSettings } from "../repositories/groups";
import type { GroupSettings } from "../repositories/groups";
import { MutationRejection } from "../utils/errors";
import { logEntry } from "./log-entries";
import type { LogContext } from "./log-entries";

/** Settings of a group that a `group.update` may change; a field left out keeps its value. */
export type GroupChanges = Pick<GroupUpdateMutation, "title" | "description" | "icon" | "currencyCode">;

/** Outcome of an applied `group.update`. */
export type AppliedGroupUpdate = {
  /** New revision of the group. */
  readonly rev: number;
  /** Number of the log row of the change. */
  readonly seq: number;
};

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
 * Applies a `group.update`: changes the settings of a group, raises its revision and writes its log row.
 *
 * The currency changes only while the group has never had an expense, deleted ones included: an expense entered in
 * the old currency must never be read in the new one. Sending the current currency again is not a change.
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

  if (next.currency !== current.currency && (await hasAnyExpense(trx, groupId))) {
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
