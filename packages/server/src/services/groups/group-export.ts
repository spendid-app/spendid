import { compareText } from "../../utils/compare";
import { isoTime } from "../../utils/time";
import type { Kysely } from "kysely";
import type { Database } from "../../db/schema";
import type { Expense } from "../../models/expenses";
import { GROUP_EXPORT_FORMAT, GROUP_EXPORT_VERSION } from "../../models/group-export";
import type { ExportedExpense, GroupExport } from "../../models/group-export";
import { createLogger } from "../../utils/logger";
import { DEFAULT_EXPORT_READS, readGroupContent } from "./group-export-reads";
import type { ExportReads, GroupContent } from "./group-export-reads";

const log = createLogger("groups");

function toExportedExpense(expense: Expense): ExportedExpense {
  return {
    id: expense.id,
    type: expense.type,
    title: expense.title,
    description: expense.description,
    date: expense.date,
    amountMinor: expense.amountMinor,
    splitMethod: expense.splitMethod,
    categoryId: expense.categoryId,
    payers: expense.payers,
    shares: expense.shares,
  };
}

function compareByDate(first: ExportedExpense, second: ExportedExpense): number {
  return compareText(first.date, second.date) || compareText(first.id, second.id);
}

function toGroupExport(content: GroupContent, now: number): GroupExport {
  const { settings } = content;

  return {
    format: GROUP_EXPORT_FORMAT,
    version: GROUP_EXPORT_VERSION,
    exportedAt: isoTime(now),
    group: {
      title: settings.title,
      description: settings.description,
      icon: settings.icon,
      currencyCode: settings.currency,
    },
    participants: content.participants.map(({ id, name, archived }) => ({ id, name, archived })),
    categories: content.categories.map(({ id, name, icon, position }) => ({ id, name, icon, position })),
    expenses: content.expenses.map(toExportedExpense).toSorted(compareByDate),
  };
}

/**
 * Reads the JSON export of a group, which an import turns into a new group.
 *
 * The group is read as it stood at one moment, in short transactions that let other requests run in between
 * ({@link readGroupContent}), so the expenses reference only participants and categories of the same state. The export
 * holds the settings, the participants, archived ones included, the categories and the live expenses with their
 * payers and shares; never an account, a membership, a payment method, the invitation link or a photo.
 *
 * @param groupId - Group to export.
 * @param userId - Account that exports it; its membership is checked again while the group is read.
 * @param now - Time of the export, in milliseconds since the epoch.
 * @param reads - How the group is read; {@link DEFAULT_EXPORT_READS} by default.
 * @returns The export, its expenses in the order of their dates, then of their identifiers.
 * @throws {ApiError} An error of {@link readGroupContent}.
 */
export async function readGroupExport(
  db: Kysely<Database>,
  groupId: string,
  userId: string,
  now: number,
  reads: ExportReads = DEFAULT_EXPORT_READS,
): Promise<GroupExport> {
  const content = await readGroupContent(db, groupId, userId, reads);

  log.debug("The export of a group is read.", {
    groupId,
    participants: content.participants.length,
    categories: content.categories.length,
    expenses: content.expenses.length,
  });

  return toGroupExport(content, now);
}
