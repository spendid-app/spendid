import { setImmediate } from "node:timers/promises";
import type { Kysely } from "kysely";
import type { Database, Executor } from "../../db/schema";
import { readTransaction } from "../../db/transaction";
import type { Category } from "../../models/categories";
import type { Expense } from "../../models/expenses";
import type { Participant } from "../../models/participants";
import { listCategories } from "../../repositories/category-reads";
import { readLogPosition } from "../../repositories/change-log-reads";
import { listLiveExpensesAfter } from "../../repositories/expense-reads";
import { readGroupSettings } from "../../repositories/groups";
import type { GroupSettings } from "../../repositories/groups";
import { listParticipants } from "../../repositories/participant-reads";
import { createLogger } from "../../utils/logger";
import { toExpense } from "../expenses/expense-views";
import { readMembership } from "./membership-access";

const log = createLogger("groups");

/** How an export reads a group: in short read transactions, so that the requests that come meanwhile are served. */
export type ExportReads = {
  /** Expenses read by one transaction. */
  readonly expensesPerRead: number;
  /** Reads in pages that writes may interrupt, after which the export reads the group in a single transaction. */
  readonly pagedAttempts: number;
  /** Waits between two transactions, so that what came during the first one runs before the second. */
  readonly pause: () => Promise<void>;
};

/** Lets the event loop run what is due, timers and incoming requests included. */
async function yieldToEventLoop(): Promise<void> {
  await setImmediate();
}

/**
 * Reads of the exports of the server.
 *
 * On SQLite no other request is served while a transaction reads: 200 expenses of 30 participants take about 25 ms,
 * still a few tens of milliseconds at 100 participants. Three interrupted reads in a row are rare outside a group
 * written to without pause.
 */
export const DEFAULT_EXPORT_READS: ExportReads = { expensesPerRead: 200, pagedAttempts: 3, pause: yieldToEventLoop };

/** Settings, participants and categories of a group, which the first transaction of a read takes with them. */
type GroupHead = {
  readonly settings: GroupSettings;
  readonly participants: readonly Participant[];
  readonly categories: readonly Category[];
};

/** What an export holds of a group, read in one state of it. */
export type GroupContent = GroupHead & {
  /** Live expenses, in the order of their identifiers. */
  readonly expenses: readonly Expense[];
};

/** A read in pages, as far as it went. */
type PagedRead = {
  /** Number of the last row of the group log when the first transaction ran: a later one that sees another stops. */
  readonly lastSeq: number;
  /** Expenses read so far, in the order of their identifiers. */
  readonly expenses: Expense[];
  /** Whether the last transaction read a full page, after which more expenses may follow. */
  readonly pageFull: boolean;
};

/** First transaction of a read in pages: the head of the group, and the read that its next pages continue. */
type FirstPage = {
  readonly head: GroupHead;
  readonly read: PagedRead;
};

function missingGroup(groupId: string): Error {
  return new Error(`The group ${groupId} does not exist.`);
}

async function readHead(executor: Executor, groupId: string): Promise<GroupHead> {
  const settings = await readGroupSettings(executor, groupId);

  if (settings === undefined) {
    throw missingGroup(groupId);
  }

  return {
    settings,
    participants: await listParticipants(executor, groupId),
    categories: await listCategories(executor, groupId),
  };
}

async function readExpensePage(
  executor: Executor,
  groupId: string,
  after: string | undefined,
  limit: number,
): Promise<Expense[]> {
  const page = await listLiveExpensesAfter(executor, groupId, { after, limit });

  return Array.from(page, ([expenseId, stored]) => toExpense(expenseId, stored));
}

/** Reads the live expenses of a group after an identifier, page after page, in the transaction of the caller. */
async function readExpensesAfter(
  executor: Executor,
  groupId: string,
  limit: number,
  read: Expense[],
): Promise<Expense[]> {
  let page: Expense[];

  do {
    page = await readExpensePage(executor, groupId, read.at(-1)?.id, limit);
    read.push(...page);
  } while (page.length >= limit);

  return read;
}

/** Reads the whole group in a single transaction, during which a SQLite server serves nothing else. */
async function readAtOnce(
  db: Kysely<Database>,
  groupId: string,
  userId: string,
  reads: ExportReads,
): Promise<GroupContent> {
  return await readTransaction(db, async (trx) => {
    await readMembership(trx, userId, groupId);

    return {
      ...(await readHead(trx, groupId)),
      expenses: await readExpensesAfter(trx, groupId, reads.expensesPerRead, []),
    };
  });
}

/** Checks the reader, then reads the head of a group, its first expenses and its log position, in one transaction. */
async function readFirstPage(db: Kysely<Database>, groupId: string, userId: string, limit: number): Promise<FirstPage> {
  return await readTransaction(db, async (trx) => {
    await readMembership(trx, userId, groupId);

    const position = await readLogPosition(trx, groupId);

    if (position === undefined) {
      throw missingGroup(groupId);
    }

    const head = await readHead(trx, groupId);
    const expenses = await readExpensePage(trx, groupId, undefined, limit);

    return { head, read: { lastSeq: position.lastSeq, expenses, pageFull: expenses.length === limit } };
  });
}

/**
 * Reads the next page of expenses in a transaction of its own.
 *
 * @returns The page, or `undefined` when a write reached the group since the first transaction of the read.
 */
async function readNextPage(
  db: Kysely<Database>,
  groupId: string,
  read: PagedRead,
  limit: number,
): Promise<Expense[] | undefined> {
  return await readTransaction(db, async (trx) => {
    const position = await readLogPosition(trx, groupId);

    return position?.lastSeq === read.lastSeq
      ? await readExpensePage(trx, groupId, read.expenses.at(-1)?.id, limit)
      : undefined;
  });
}

/**
 * Reads the pages that follow, each after a pause.
 *
 * @returns Every live expense, or `undefined` when a write reached the group during the read.
 */
async function readRemainingPages(
  db: Kysely<Database>,
  groupId: string,
  read: PagedRead,
  reads: ExportReads,
): Promise<Expense[] | undefined> {
  let pageFull = read.pageFull;

  while (pageFull) {
    await reads.pause();

    const page = await readNextPage(db, groupId, read, reads.expensesPerRead);

    if (page === undefined) {
      return undefined;
    }

    read.expenses.push(...page);
    pageFull = page.length === reads.expensesPerRead;
  }

  return read.expenses;
}

/** Reads a group in pages, and gives up as soon as a write reaches it, which would mix two states in the export. */
async function readInPages(
  db: Kysely<Database>,
  groupId: string,
  userId: string,
  reads: ExportReads,
): Promise<GroupContent | undefined> {
  const { head, read } = await readFirstPage(db, groupId, userId, reads.expensesPerRead);
  const expenses = await readRemainingPages(db, groupId, read, reads);

  return expenses === undefined ? undefined : { ...head, expenses };
}

async function readInAttempts(
  db: Kysely<Database>,
  groupId: string,
  userId: string,
  reads: ExportReads,
): Promise<GroupContent> {
  for (let attempt = 1; attempt <= reads.pagedAttempts; attempt += 1) {
    const content = await readInPages(db, groupId, userId, reads);

    if (content !== undefined) {
      return content;
    }

    log.debug("A write reached a group during the read of its export; the read starts again.", { groupId, attempt });
    await reads.pause();
  }

  log.debug("Writes interrupted every read in pages of a group; its export reads it in one transaction.", {
    groupId,
    attempts: reads.pagedAttempts,
  });

  return await readAtOnce(db, groupId, userId, reads);
}

/**
 * Reads what an export holds of a group, as it stood at one moment, in short transactions.
 *
 * The first transaction reads the settings, the participants, the categories, the first page of the live expenses and
 * the number of the last row of the group log; each next page is read in a transaction of its own, after a pause that
 * lets the requests that came meanwhile run. Every write to what an export holds adds a row to the log in the same
 * transaction, so a page that sees the same number sees the state of the first one: a page that sees another number
 * throws the read away, and the read starts again. After {@link ExportReads.pagedAttempts} interrupted reads, the
 * group is read in a single transaction, as consistent and as long as all of them.
 *
 * The first transaction of each attempt, the single one included, checks that the reader is still a member. A removal
 * adds a row to the log, so the read starts again and stops there: nothing written after it is read.
 *
 * @param groupId - Group to read.
 * @param userId - Account that reads it, which must be a member.
 * @param reads - Size of a page, attempts and pause; {@link DEFAULT_EXPORT_READS} by default.
 * @returns The group, its expenses in the order of their identifiers.
 * @throws {ApiError} `not_found` when the account is not a member of the group or the group does not exist,
 *   `group_deleted` when the group was deleted.
 */
export async function readGroupContent(
  db: Kysely<Database>,
  groupId: string,
  userId: string,
  reads: ExportReads = DEFAULT_EXPORT_READS,
): Promise<GroupContent> {
  return await readInAttempts(db, groupId, userId, reads);
}
