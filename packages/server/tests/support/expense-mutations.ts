import type { Kysely } from "kysely";
import type { Database } from "../../src/db/schema";
import type { ExpenseInput, ExpenseUpsert } from "../../src/models/expenses";
import type { AppliedDelete, AppliedUpsert } from "../../src/models/mutations";
import { applyExpenseDelete, applyExpenseUpsert } from "../../src/services/expenses/expenses";
import type { ExpenseLimits } from "../../src/services/expenses/expenses";
import type { LogContext } from "../../src/services/groups/log-entries";
import { compareByParticipant } from "../../src/services/expenses/participant-ids";
import { FIXTURE_CONTEXT, applyLocked } from "./group-rows";

/** Limits of the expense mutations of the tests, high enough that only a test of the limit reaches them. */
const TEST_EXPENSE_LIMITS: ExpenseLimits = { expensesPerGroup: 10_000 };

/** Payer or share, whose participant sorts it. */
type ParticipantPart = {
  readonly participantId: string;
};

/** Fields of an expense that each test chooses, and those it changes. */
export type ExpenseInputFields = Partial<ExpenseInput> & Pick<ExpenseInput, "amountMinor" | "payers" | "shares">;

/**
 * Builds the input of an expense in euros split evenly, without description or category.
 *
 * @param fields - Amount, payers and shares, and the fields that differ.
 * @returns The input of the expense.
 */
export function expenseInput(fields: ExpenseInputFields): ExpenseInput {
  return {
    type: "expense",
    title: "Dinner",
    description: null,
    date: "2026-05-01",
    currencyCode: "EUR",
    splitMethod: "even",
    categoryId: null,
    ...fields,
  };
}

/**
 * Builds an expense in euros paid by one participant and split evenly between others.
 *
 * @param payerId - Participant who pays the whole amount.
 * @param sharerIds - Participants concerned, in the order of the input.
 * @param amountMinor - Amount of the expense, in cents.
 * @returns The validated input of the expense.
 */
export function evenExpense(payerId: string, sharerIds: readonly string[], amountMinor = 3000): ExpenseInput {
  return expenseInput({
    amountMinor,
    payers: [{ participantId: payerId, amountMinor }],
    shares: sharerIds.map((participantId) => ({ participantId })),
  });
}

/**
 * Applies an `expense.upsert` as the batch does, in a write transaction that holds the group lock.
 *
 * @param db - Migrated test database.
 * @param groupId - Group of the expense.
 * @param upsert - Expense to create or edit.
 * @param limits - Limits of the instance; {@link TEST_EXPENSE_LIMITS} by default.
 * @returns The new revision and the number of the log row.
 */
export async function upsertExpense(
  db: Kysely<Database>,
  groupId: string,
  upsert: ExpenseUpsert,
  limits: ExpenseLimits = TEST_EXPENSE_LIMITS,
): Promise<AppliedUpsert> {
  return await applyLocked(db, groupId, async (trx) => {
    return await applyExpenseUpsert(trx, groupId, upsert, limits, FIXTURE_CONTEXT);
  });
}

/**
 * Applies an `expense.delete` as the batch does, in a write transaction that holds the group lock.
 *
 * @param db - Migrated test database.
 * @param groupId - Group of the expense.
 * @param expenseId - Expense to delete.
 * @param context - Actor and time of the deletion; {@link FIXTURE_CONTEXT} by default.
 * @returns The number of the log row, `null` when nothing was written.
 */
export async function deleteExpense(
  db: Kysely<Database>,
  groupId: string,
  expenseId: string,
  context: LogContext = FIXTURE_CONTEXT,
): Promise<AppliedDelete> {
  return await applyLocked(db, groupId, async (trx) => {
    return await applyExpenseDelete(trx, groupId, expenseId, context);
  });
}

/**
 * Sorts payers or shares by participant, as `core` sorts the shares it computes.
 *
 * @param parts - Payers or shares, in any order.
 * @returns A sorted copy.
 */
export function byParticipant<Part extends ParticipantPart>(parts: readonly Part[]): Part[] {
  return parts.toSorted(compareByParticipant);
}
