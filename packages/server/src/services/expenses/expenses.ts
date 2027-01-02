import type { ServerLimits } from "@spendid/shared";
import type { Transaction } from "kysely";
import type { Database } from "../../db/schema";
import type {
  ExpenseFields,
  ExpenseInput,
  ExpenseParts,
  ExpenseUpsert,
  StoredPayer,
  StoredShare,
} from "../../models/expenses";
import type { AppliedDelete, AppliedUpsert } from "../../models/mutations";
import { readCategory } from "../../repositories/category-reads";
import { appendLogEntry } from "../../repositories/change-log";
import { isDeletionLogged } from "../../repositories/change-log-reads";
import { countLiveExpenses, readExpense } from "../../repositories/expense-reads";
import type { StoredExpense } from "../../repositories/expense-reads";
import {
  insertExpense,
  markExpenseDeleted,
  replaceExpenseParts,
  updateExpense,
} from "../../repositories/expense-writes";
import { readGroupSettings } from "../../repositories/groups";
import { MutationRejection } from "../../utils/errors";
import { compareByParticipant } from "./participant-ids";
import { assertExpenseCurrency, checkExpenseSums } from "./expense-checks";
import { expenseLogEntry } from "./expense-log";
import { computeExpenseParts } from "./expense-parts";
import { changedKeys } from "../groups/log-entries";
import type { LogContext } from "../groups/log-entries";
import { assertParticipantReferences } from "./participant-references";

/** Limits that creating an expense respects. */
export type ExpenseLimits = Pick<ServerLimits, "expensesPerGroup">;

/** Expense as a write leaves it: its fields, its payers and its shares. */
type ExpenseVersion = ExpenseFields & ExpenseParts;

/** Payer or share of an expense, entered or stored. */
type ParticipantPart = {
  readonly participantId: string;
};

/** Payers and shares of an expense, entered or stored: who takes part in it. */
type ExpenseParticipants = {
  readonly payers: readonly ParticipantPart[];
  readonly shares: readonly ParticipantPart[];
};

/** Stored expense with its identifier, as an edit reads it. */
type CurrentExpense = StoredExpense & {
  readonly id: string;
};

type ChangedField = keyof ExpenseVersion;

const FIELD_NAMES: readonly (keyof ExpenseFields)[] = [
  "type",
  "title",
  "description",
  "date",
  "amountMinor",
  "splitMethod",
  "categoryId",
];

/** Picks the stored fields of an expense, apart from its payers and shares. */
function fieldsOf(expense: ExpenseInput): ExpenseFields {
  return {
    type: expense.type,
    title: expense.title,
    description: expense.description,
    date: expense.date,
    amountMinor: expense.amountMinor,
    splitMethod: expense.splitMethod,
    categoryId: expense.categoryId,
  };
}

function participantIdsOf(expense: ExpenseParticipants): string[] {
  return [...new Set([...expense.payers, ...expense.shares].map((part) => part.participantId))];
}

function payersKey(payers: readonly StoredPayer[]): string {
  return payers
    .toSorted(compareByParticipant)
    .map((payer) => `${payer.participantId}:${payer.amount}`)
    .join(",");
}

function sharesKey(shares: readonly StoredShare[]): string {
  return shares
    .toSorted(compareByParticipant)
    .map((share) => `${share.participantId}:${share.input}:${share.amount}`)
    .join(",");
}

function changedFields(current: StoredExpense, next: ExpenseVersion): ChangedField[] {
  return changedKeys<ChangedField>([
    ...FIELD_NAMES.map((field): readonly [ChangedField, boolean] => [field, next[field] !== current[field]]),
    ["payers", payersKey(next.payers) !== payersKey(current.payers)],
    ["shares", sharesKey(next.shares) !== sharesKey(current.shares)],
  ]);
}

async function readGroupCurrency(trx: Transaction<Database>, groupId: string): Promise<string> {
  const settings = await readGroupSettings(trx, groupId);

  if (settings === undefined) {
    throw new Error(`The group ${groupId} does not exist.`);
  }

  return settings.currency;
}

function assertLive(expenseId: string, current: StoredExpense | undefined): void {
  if (current !== undefined && current.deletedAt !== null) {
    throw new Error(`The expense ${expenseId} is deleted: an edit of a deleted expense is a conflict.`);
  }
}

async function assertRoomForExpense(trx: Transaction<Database>, groupId: string, limits: ExpenseLimits): Promise<void> {
  if ((await countLiveExpenses(trx, groupId)) >= limits.expensesPerGroup) {
    throw new MutationRejection("limit_reached", "The group already has the maximum number of expenses.");
  }
}

/**
 * Reads the category that an expense keeps: none for one that the group deleted.
 *
 * The client may not have known of the deletion when its user wrote the expense.
 */
async function keptCategoryId(
  trx: Transaction<Database>,
  groupId: string,
  categoryId: string | null,
): Promise<string | null> {
  if (categoryId === null || (await readCategory(trx, groupId, categoryId)) !== undefined) {
    return categoryId;
  }

  if (await isDeletionLogged(trx, groupId, "category", categoryId)) {
    return null;
  }

  throw new MutationRejection("invalid_reference", `The category ${categoryId} was never in the group.`);
}

async function assertParticipants(
  trx: Transaction<Database>,
  groupId: string,
  expense: ExpenseInput,
  current: StoredExpense | undefined,
): Promise<void> {
  await assertParticipantReferences(
    trx,
    groupId,
    participantIdsOf(expense),
    new Set(current === undefined ? [] : participantIdsOf(current)),
  );
}

async function createExpense(
  trx: Transaction<Database>,
  groupId: string,
  expenseId: string,
  next: ExpenseVersion,
  context: LogContext,
): Promise<AppliedUpsert> {
  await insertExpense(trx, { ...next, id: expenseId, groupId, createdBy: context.actorUserId, createdAt: context.now });
  await replaceExpenseParts(trx, groupId, expenseId, next);
  await checkExpenseSums(trx, groupId, expenseId);

  const { seq } = await appendLogEntry(trx, groupId, expenseLogEntry({ ...next, id: expenseId }, "upsert", context));

  return { rev: 1, seq };
}

async function changeExpense(
  trx: Transaction<Database>,
  groupId: string,
  current: CurrentExpense,
  next: ExpenseVersion,
  context: LogContext,
): Promise<AppliedUpsert> {
  const rev = current.rev + 1;

  await updateExpense(trx, groupId, current.id, { ...next, rev, updatedAt: context.now });
  await replaceExpenseParts(trx, groupId, current.id, next);
  await checkExpenseSums(trx, groupId, current.id);

  const { seq } = await appendLogEntry(
    trx,
    groupId,
    expenseLogEntry({ ...next, id: current.id }, "upsert", context, {
      fields: changedFields(current, next),
      previousAmountMinor: current.amountMinor,
    }),
  );

  return { rev, seq };
}

/**
 * Applies an `expense.upsert`: creates or edits an expense or a reimbursement, computes its shares, writes its log row.
 *
 * The rules of the server come first, each with its own code: the currency of the expense, the limit of expenses on a
 * creation, then the references to its category and its participants; a category that the group deleted counts as none.
 * The shares are then computed with `core` from the inputs of the split, on every write, so a share sent by a client
 * never counts; a rule of `core` that the inputs break rejects the mutation with `invalid_mutation` and the code of that
 * rule. Last, the stored payers and shares are checked against the amount. Any member edits any expense.
 *
 * @param upsert - Validated expense, with the inputs of its split.
 * @param context - Account behind the mutation, and time of the change.
 * @returns The new revision and the number of the log row.
 * @throws {MutationRejection} `currency_mismatch` when the expense is not in the currency of the group,
 *   `limit_reached` when a creation exceeds the live expenses of the group, `invalid_reference` for a category the
 *   group never had or a participant the expense may not reference, `invalid_mutation` for a rule of `core`.
 * @throws {Error} The expense is deleted: the batch answers the edit of a deleted expense with a conflict first.
 */
export async function applyExpenseUpsert(
  trx: Transaction<Database>,
  groupId: string,
  upsert: ExpenseUpsert,
  limits: ExpenseLimits,
  context: LogContext,
): Promise<AppliedUpsert> {
  const currency = await readGroupCurrency(trx, groupId);

  assertExpenseCurrency(currency, upsert.expense.currencyCode);

  const current = await readExpense(trx, groupId, upsert.entityId);

  assertLive(upsert.entityId, current);

  if (current === undefined) {
    await assertRoomForExpense(trx, groupId, limits);
  }

  const categoryId = await keptCategoryId(trx, groupId, upsert.expense.categoryId);

  await assertParticipants(trx, groupId, upsert.expense, current);

  const next: ExpenseVersion = {
    ...fieldsOf({ ...upsert.expense, categoryId }),
    ...computeExpenseParts(upsert.expense, currency),
  };

  if (current === undefined) {
    return await createExpense(trx, groupId, upsert.entityId, next, context);
  }

  return await changeExpense(trx, groupId, { ...current, id: upsert.entityId }, next, context);
}

/**
 * Applies an `expense.delete`: deletes the expense logically and writes its log row.
 *
 * The expense leaves the screens and the balances but stays until the purge of the tombstones; its log row keeps its
 * title and amount. Deleting an expense that is already deleted, or that the group never had, does nothing.
 *
 * @param context - Account behind the mutation, and time of the deletion.
 * @returns The number of the log row, `null` when the expense was already gone.
 */
export async function applyExpenseDelete(
  trx: Transaction<Database>,
  groupId: string,
  expenseId: string,
  context: LogContext,
): Promise<AppliedDelete> {
  const current = await readExpense(trx, groupId, expenseId);

  if (current === undefined || current.deletedAt !== null) {
    return { seq: null };
  }

  await markExpenseDeleted(trx, groupId, expenseId, { rev: current.rev + 1, deletedAt: context.now });

  const { seq } = await appendLogEntry(trx, groupId, expenseLogEntry({ ...current, id: expenseId }, "delete", context));

  return { seq };
}
