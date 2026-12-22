import type { LoggedExpense } from "../../models/expenses";
import type { LogEntry } from "../../repositories/change-log";
import { logEntry } from "../groups/log-entries";
import { compareByParticipant } from "./participant-ids";
import type { LogContext, LogSummary } from "../groups/log-entries";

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

  return payerId === undefined || payeeId === undefined ? {} : { payerId, payeeId };
}

/**
 * Names the participants who paid an expense, by their identifiers, in the order of the stored expense.
 *
 * A stored expense lists its payers by participant, so that the creation, an edit and the delete of the same expense
 * name its payers in the same order. A reimbursement names its single payer as `payerId` instead, next to its payee.
 */
function expensePayers(expense: LoggedExpense): LogSummary {
  return { payerIds: expense.payers.toSorted(compareByParticipant).map((payer) => payer.participantId) };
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
 * expense was once the purge of the tombstones removes its data; an expense also names its payers, a reimbursement its
 * payer and its payee, and an edit the changed fields and the amount before it, when the edit changed it. Participants are named by their
 * identifiers only, never by their names.
 *
 * @param expense - Expense as it stands after the write; the deleted version for a delete.
 * @param op - Whether the expense was written or deleted.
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
    ...(expense.type === "reimbursement" ? reimbursementParties(expense) : expensePayers(expense)),
    ...editSummary(expense, edit),
  });
}
