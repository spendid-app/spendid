import { SNAPSHOT_PAGE_SIZE } from "@spendid/shared";
import type { Kysely } from "kysely";
import type { Database, Executor } from "../db/schema";
import { readTransaction } from "../db/transaction";
import type { Expense } from "../models/expenses";
import { GROUP_EXPORT_FORMAT, GROUP_EXPORT_VERSION } from "../models/group-export";
import type { ExportedExpense, GroupExport } from "../models/group-export";
import { listCategories } from "../repositories/category-reads";
import { listLiveExpensesAfter } from "../repositories/expense-reads";
import { readGroupSettings } from "../repositories/groups";
import { listParticipants } from "../repositories/participant-reads";
import { createLogger } from "../utils/logger";
import { toExpense } from "./expense-views";

const log = createLogger("groups");

/** Expenses read by one query of an export, as many as a page of the snapshot holds. */
const EXPENSES_PER_READ = SNAPSHOT_PAGE_SIZE;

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
  if (first.date !== second.date) {
    return first.date < second.date ? -1 : 1;
  }

  return first.id < second.id ? -1 : 1;
}

/** Reads the live expenses of a group after an identifier, page after page, into the expenses read so far. */
async function readLiveExpensesAfter(
  executor: Executor,
  groupId: string,
  after: string | undefined,
  read: ExportedExpense[],
): Promise<ExportedExpense[]> {
  const page = await listLiveExpensesAfter(executor, groupId, {
    after,
    limit: EXPENSES_PER_READ,
  });

  for (const [expenseId, stored] of page) {
    read.push(toExportedExpense(toExpense(expenseId, stored)));
  }

  if (page.size < EXPENSES_PER_READ) {
    return read;
  }

  return await readLiveExpensesAfter(executor, groupId, read.at(-1)?.id, read);
}

/**
 * Reads the JSON export of a group, which an import turns into a new group.
 *
 * Everything is read in one read transaction, so the expenses reference only participants and categories of the
 * same state. The export holds the settings, the participants, archived and anonymized ones included, the categories
 * and the live expenses with their payers and shares; never an account, a membership, a payment method, the
 * invitation link or a photo.
 *
 * @param groupId - Group to export; the caller checked that the account is a member.
 * @param now - Time of the export, in milliseconds since the epoch.
 * @returns The export, its expenses in the order of their dates, then of their identifiers.
 */
export async function readGroupExport(db: Kysely<Database>, groupId: string, now: number): Promise<GroupExport> {
  return await readTransaction(db, async (trx) => await readGroupExportIn(trx, groupId, now));
}

/**
 * Reads the JSON export of a group within the transaction of the caller, as {@link readGroupExport} does.
 *
 * @param executor - Transaction that sees one state of the group.
 * @param groupId - Group to export.
 * @param now - Time of the export, in milliseconds since the epoch.
 */
export async function readGroupExportIn(executor: Executor, groupId: string, now: number): Promise<GroupExport> {
  const settings = await readGroupSettings(executor, groupId);

  if (settings === undefined) {
    throw new Error(`The group ${groupId} does not exist.`);
  }

  const participants = await listParticipants(executor, groupId);
  const categories = await listCategories(executor, groupId);
  const expenses = await readLiveExpensesAfter(executor, groupId, undefined, []);

  log.debug("The export of a group is read.", {
    groupId,
    participants: participants.length,
    categories: categories.length,
    expenses: expenses.length,
  });

  return {
    format: GROUP_EXPORT_FORMAT,
    version: GROUP_EXPORT_VERSION,
    exportedAt: new Date(now).toISOString(),
    group: {
      title: settings.title,
      description: settings.description,
      icon: settings.icon,
      currencyCode: settings.currency,
    },
    participants: participants.map(({ id, name, archived, anonymized }) => ({
      id,
      name,
      archived,
      anonymized,
    })),
    categories: categories.map(({ id, name, icon, position }) => ({
      id,
      name,
      icon,
      position,
    })),
    expenses: expenses.toSorted(compareByDate),
  };
}
