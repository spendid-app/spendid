import type { LoggedExpense } from "../models/expenses";
import type { LogEntry } from "../repositories/change-log";
import { logEntry } from "./log-entries";
import type { LogContext, LogSummary } from "./log-entries";

/** What an edit of an expense changed: the names of the fields, and the amount the expense had before. */
export type ExpenseEdit = {
  /** Fields changed by the edit, named as in the API. */
  readonly fields: readonly string[];
  /** Amount of the expense before the edit, in minor units; left out when the edit keeps it. */
  readonly previousAmountMinor?: number;
};

/**
 * Names the payer and the payee of a reimbursement, by their participants.
 *
 * A reimbursement has one payer and one share owed by another participant, which `core` checks on every write.
 */
function reimbursementParties(expense: LoggedExpense): LogSummary {
  const payerId = expense.payers[0]?.participantId;
  const payeeId = expense.shares.find((share) => share.participantId !== payerId)?.participantId;

  return payerId === undefined || payeeId === undefined
    ? {}
    : {
        payerId,
        payeeId,
      };
}

function editSummary(expense: LoggedExpense, edit: ExpenseEdit | undefined): LogSummary {
  if (edit === undefined) {
    return {};
  }

  const previousAmountMinor = edit.previousAmountMinor;

  return {
    fields: edit.fields,
    ...(previousAmountMinor === undefined || previousAmountMinor === expense.amountMinor
      ? {}
      : { previousAmountMinor: String(previousAmountMinor) }),
  };
}

/**
 * Builds the log row of a write of an expense, whose summary names the expense for the activity feed.
 *
 * The summary keeps the kind, the title and the amount, as a decimal string, so that the row still says what the
 * expense was once the purge of the tombstones removes its data; a reimbursement also names its payer and its payee,
 * and an edit the changed fields and the amount before it, when the edit changed it. Participants are named by their
 * identifiers only, never by their names.
 *
 * @param expense - Expense as it stands after the write; the deleted version for a delete.
 * @param op - Whether the expense was written or deleted.
 * @param context - Actor and time of the write.
 * @param edit - What an edit changed; left out for a creation or a delete.
 * @returns The row, for the log helper to number and write.
 */
export function expenseLogEntry(
  expense: LoggedExpense,
  op: LogEntry["op"],
  context: LogContext,
  edit?: ExpenseEdit,
): LogEntry {
  return logEntry("expense", expense.id, op, context, {
    type: expense.type,
    title: expense.title,
    amountMinor: String(expense.amountMinor),
    ...(expense.type === "reimbursement" ? reimbursementParties(expense) : {}),
    ...editSummary(expense, edit),
  });
}
