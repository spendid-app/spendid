import type { ExpressionBuilder, RawBuilder, Selectable, SelectQueryBuilder } from "kysely";
import { aggregateAsText, parseAggregate } from "../db/dialect/aggregate";
import type { Database, Executor } from "../db/schema";
import type { ExpenseFields, ExpenseParts, StoredPayer, StoredShare } from "../models/expenses";
import type { IdRange } from "../models/snapshot";
import { chunksOf, mapInSequence } from "../utils/sequence";

/** Amount of an expense and the sums of the amounts of its payers and of its shares, exact, in minor units. */
export type ExpenseTotals = {
  readonly amount: bigint;
  /** Sum of the amounts paid by the payers, zero without a payer. */
  readonly paid: bigint;
  /** Sum of the shares owed, zero without a share. */
  readonly owed: bigint;
};

/** Expense as the server stores it, deleted or not, with its payers and shares. */
export type StoredExpense = ExpenseFields &
  ExpenseParts & {
    readonly rev: number;
    /** Account that created the expense; `null` once that account is deleted. */
    readonly createdBy: string | null;
    /** Time of the creation, in milliseconds since the epoch. */
    readonly createdAt: number;
    /** Time of the last change, in milliseconds since the epoch; the creation until an edit. */
    readonly updatedAt: number;
    /** Time of the logical deletion, in milliseconds since the epoch; `null` while the expense is live. */
    readonly deletedAt: number | null;
  };

type ExpensePart = "expense_payers" | "expense_shares";

function sumOfPart(eb: ExpressionBuilder<Database, "expenses">, part: ExpensePart): RawBuilder<string> {
  return aggregateAsText(
    eb
      .selectFrom(part)
      .select((parts) => parts.fn.sum("amount").as("total"))
      .whereRef(`${part}.expense_id`, "=", "expenses.id")
      .whereRef(`${part}.group_id`, "=", "expenses.group_id"),
  );
}

/**
 * Reads the amount of an expense with the sums of its payers and of its shares, in one query.
 *
 * @param expenseId - Expense to read, deleted or not.
 * @returns The totals, or `undefined` when the group has no such expense.
 */
export async function readExpenseTotals(
  executor: Executor,
  groupId: string,
  expenseId: string,
): Promise<ExpenseTotals | undefined> {
  const row = await executor
    .selectFrom("expenses")
    .select((eb) => ["amount", sumOfPart(eb, "expense_payers").as("paid"), sumOfPart(eb, "expense_shares").as("owed")])
    .where("group_id", "=", groupId)
    .where("id", "=", expenseId)
    .executeTakeFirst();

  if (row === undefined) {
    return undefined;
  }

  return {
    amount: BigInt(row.amount),
    paid: parseAggregate(row.paid),
    owed: parseAggregate(row.owed),
  };
}

/**
 * Tells whether a group has an expense, deleted expenses included.
 *
 * @param groupId - Group to check.
 */
export async function hasAnyExpense(executor: Executor, groupId: string): Promise<boolean> {
  const row = await executor.selectFrom("expenses").select("id").where("group_id", "=", groupId).executeTakeFirst();

  return row !== undefined;
}

/**
 * Tells whether a group has a given expense that is not deleted, reimbursements included.
 *
 * @param expenseId - Expense to look for.
 */
export async function hasLiveExpense(executor: Executor, groupId: string, expenseId: string): Promise<boolean> {
  const row = await executor
    .selectFrom("expenses")
    .select("id")
    .where("group_id", "=", groupId)
    .where("id", "=", expenseId)
    .where("deleted_at", "is", null)
    .executeTakeFirst();

  return row !== undefined;
}

/**
 * Counts the live expenses of a group, reimbursements included and deleted expenses left out.
 *
 * @param groupId - Group whose expenses are counted.
 */
export async function countLiveExpenses(executor: Executor, groupId: string): Promise<number> {
  const row = await executor
    .selectFrom("expenses")
    .select(({ fn }) => fn.countAll<number>().as("count"))
    .where("group_id", "=", groupId)
    .where("deleted_at", "is", null)
    .executeTakeFirstOrThrow();

  return row.count;
}

/**
 * Expenses that one read binds at most, in a list of identifiers.
 *
 * A list stays well below what PostgreSQL (65,535) and a stock SQLite (32,766) bind in one statement.
 */
const EXPENSES_PER_READ = 1000;

/** Columns of an expense that the reads of whole expenses select. */
const EXPENSE_COLUMNS = [
  "id",
  "type",
  "title",
  "description",
  "spent_at",
  "amount",
  "split_method",
  "category_id",
  "rev",
  "created_by",
  "created_at",
  "updated_at",
  "deleted_at",
] as const;

type ExpenseRow = Pick<Selectable<Database["expenses"]>, (typeof EXPENSE_COLUMNS)[number]>;

type ExpensePartRow = {
  readonly expense_id: string;
};

function selectExpenses(executor: Executor, groupId: string): SelectQueryBuilder<Database, "expenses", ExpenseRow> {
  return executor.selectFrom("expenses").select(EXPENSE_COLUMNS).where("group_id", "=", groupId);
}

function partsByExpense<Row extends ExpensePartRow, Part>(
  rows: readonly Row[],
  toPart: (row: Row) => Part,
): ReadonlyMap<string, Part[]> {
  return new Map(
    Array.from(
      Map.groupBy(rows, (row) => row.expense_id),
      ([expenseId, expenseRows]) => [expenseId, expenseRows.map(toPart)],
    ),
  );
}

async function readPayersOf(
  executor: Executor,
  groupId: string,
  expenseIds: readonly string[],
): Promise<ReadonlyMap<string, StoredPayer[]>> {
  const rows = await executor
    .selectFrom("expense_payers")
    .select(["expense_id", "participant_id", "amount"])
    .where("group_id", "=", groupId)
    .where("expense_id", "in", expenseIds)
    .execute();

  return partsByExpense(rows, (row) => ({
    participantId: row.participant_id,
    amount: row.amount,
  }));
}

async function readSharesOf(
  executor: Executor,
  groupId: string,
  expenseIds: readonly string[],
): Promise<ReadonlyMap<string, StoredShare[]>> {
  const rows = await executor
    .selectFrom("expense_shares")
    .select(["expense_id", "participant_id", "weight", "amount"])
    .where("group_id", "=", groupId)
    .where("expense_id", "in", expenseIds)
    .execute();

  return partsByExpense(rows, (row) => ({
    participantId: row.participant_id,
    input: row.weight,
    amount: row.amount,
  }));
}

/** Adds their payers and shares to expense rows, in two queries whatever the number of rows. */
async function withParts(
  executor: Executor,
  groupId: string,
  rows: readonly ExpenseRow[],
): Promise<Map<string, StoredExpense>> {
  if (rows.length === 0) {
    return new Map();
  }

  const expenseIds = rows.map((row) => row.id);
  const payers = await readPayersOf(executor, groupId, expenseIds);
  const shares = await readSharesOf(executor, groupId, expenseIds);

  return new Map(
    rows.map((row) => [
      row.id,
      {
        type: row.type,
        title: row.title,
        description: row.description,
        date: row.spent_at,
        amountMinor: row.amount,
        splitMethod: row.split_method,
        categoryId: row.category_id,
        payers: payers.get(row.id) ?? [],
        shares: shares.get(row.id) ?? [],
        rev: row.rev,
        createdBy: row.created_by,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        deletedAt: row.deleted_at,
      },
    ]),
  );
}

/**
 * Reads expenses of a group with their payers and their shares, in three queries per {@link EXPENSES_PER_READ}.
 *
 * @param expenseIds - Expenses to read, deleted or not.
 * @returns The expenses the group has, by identifier; one it lacks is left out. Payers and shares come in no order.
 */
export async function readExpenses(
  executor: Executor,
  groupId: string,
  expenseIds: readonly string[],
): Promise<Map<string, StoredExpense>> {
  const chunks = await mapInSequence(
    chunksOf(expenseIds, EXPENSES_PER_READ),
    async (chunk) =>
      await withParts(executor, groupId, await selectExpenses(executor, groupId).where("id", "in", chunk).execute()),
  );

  return new Map(chunks.flatMap((chunk) => Array.from(chunk)));
}

/**
 * Reads the live expenses of a group in the order of their identifiers, after one of them, with their parts.
 *
 * @param groupId - Group whose expenses are read, reimbursements included and deleted ones left out.
 * @param range - Identifier after which they start, and how many to read at most.
 * @returns The expenses by identifier, in the order of the identifiers. Payers and shares come in no order.
 */
export async function listLiveExpensesAfter(
  executor: Executor,
  groupId: string,
  range: IdRange,
): Promise<Map<string, StoredExpense>> {
  let query = selectExpenses(executor, groupId).where("deleted_at", "is", null);

  if (range.after !== undefined) {
    query = query.where("id", ">", range.after);
  }

  return await withParts(executor, groupId, await query.orderBy("id").limit(range.limit).execute());
}

/**
 * Reads an expense of a group with its payers and its shares.
 *
 * @param expenseId - Expense to read, deleted or not.
 * @returns The expense, or `undefined` when the group has no such expense; its payers and shares come in no order.
 */
export async function readExpense(
  executor: Executor,
  groupId: string,
  expenseId: string,
): Promise<StoredExpense | undefined> {
  return (await readExpenses(executor, groupId, [expenseId])).get(expenseId);
}

/**
 * Lists the groups that have an expense deleted before a time, deleted groups included.
 *
 * @param deletedBefore - Time before which a deletion counts, in milliseconds since the epoch.
 * @returns The identifiers of the groups, each once.
 */
export async function listGroupsWithExpensesDeletedBefore(
  executor: Executor,
  deletedBefore: number,
): Promise<string[]> {
  const rows = await executor
    .selectFrom("expenses")
    .select("group_id")
    .distinct()
    .where("deleted_at", "<", deletedBefore)
    .orderBy("group_id")
    .execute();

  return rows.map((row) => row.group_id);
}
