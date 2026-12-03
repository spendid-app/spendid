import type { Insertable } from "kysely";
import type { Database, Executor } from "../db/schema";
import type { ExpenseFields, ExpenseParts } from "../models/expenses";
import { nameKey } from "../utils/names";
import { chunksOf, mapInSequence } from "../utils/sequence";

/**
 * Rows that one insert writes at most.
 *
 * An expense row binds 13 parameters, so a chunk stays well below what PostgreSQL (65,535) and SQLite (32,766) bind.
 */
const ROWS_PER_INSERT = 1000;

/** Participant of an imported group, under its new identifier. */
export type ImportedParticipant = {
  readonly id: string;
  /** Name, already trimmed; its case-insensitive key is derived from it. */
  readonly name: string;
  readonly archived: boolean;
  /** Whether the account once linked to it was deleted; such a participant is archived too. */
  readonly anonymized: boolean;
};

/** Expense of an imported group, under its new identifier, with its payers and the shares the server computed. */
export type ImportedExpense = ExpenseFields &
  ExpenseParts & {
    readonly id: string;
  };

/** Account and time of an import, written on each expense as its creation. */
export type ImportOrigin = {
  readonly userId: string;
  /** Milliseconds since the epoch. */
  readonly now: number;
};

async function insertInChunks<Table extends keyof Database>(
  executor: Executor,
  table: Table,
  rows: readonly Insertable<Database[Table]>[],
): Promise<void> {
  await mapInSequence(chunksOf(rows, ROWS_PER_INSERT), async (chunk) => {
    await executor.insertInto(table).values(chunk).execute();
  });
}

/**
 * Inserts the participants of an imported group, archived and anonymized ones included.
 *
 * @param groupId - New group.
 * @param participants - Participants, the names of the active ones unique, case-insensitive.
 */
export async function insertImportedParticipants(
  executor: Executor,
  groupId: string,
  participants: readonly ImportedParticipant[],
): Promise<void> {
  await insertInChunks(
    executor,
    "participants",
    participants.map((participant) => ({
      id: participant.id,
      group_id: groupId,
      name: participant.name,
      name_key: nameKey(participant.name),
      archived: participant.archived,
      anonymized: participant.anonymized,
    })),
  );
}

/**
 * Inserts the expenses of an imported group at revision 1, with their payers and their shares.
 *
 * @param groupId - New group, whose participants and categories the expenses reference.
 * @param expenses - Expenses, each with payers and shares that sum to its amount.
 * @param origin - Account that imports the group, written as the creator of each expense, and time of the import.
 */
export async function insertImportedExpenses(
  executor: Executor,
  groupId: string,
  expenses: readonly ImportedExpense[],
  origin: ImportOrigin,
): Promise<void> {
  await insertInChunks(
    executor,
    "expenses",
    expenses.map((expense) => ({
      id: expense.id,
      group_id: groupId,
      type: expense.type,
      title: expense.title,
      description: expense.description,
      spent_at: expense.date,
      amount: expense.amountMinor,
      split_method: expense.splitMethod,
      category_id: expense.categoryId,
      created_by: origin.userId,
      created_at: origin.now,
      updated_at: origin.now,
    })),
  );
  await insertInChunks(
    executor,
    "expense_payers",
    expenses.flatMap((expense) =>
      expense.payers.map((payer) => ({
        expense_id: expense.id,
        group_id: groupId,
        participant_id: payer.participantId,
        amount: payer.amount,
      })),
    ),
  );
  await insertInChunks(
    executor,
    "expense_shares",
    expenses.flatMap((expense) =>
      expense.shares.map((share) => ({
        expense_id: expense.id,
        group_id: groupId,
        participant_id: share.participantId,
        weight: share.input,
        amount: share.amount,
      })),
    ),
  );
}
