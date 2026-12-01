import type { LogEntry } from "../repositories/change-log";
import { logEntry } from "./log-entries";
import type { LogContext } from "./log-entries";

/** What the activity feed shows of an expense: its identifier, title and amount. */
export type LoggedExpense = {
  readonly id: string;
  readonly title: string;
  /** Amount of the expense, in minor units. */
  readonly amountMinor: number;
};

/**
 * Builds the log row of a write of an expense, whose summary names the expense for the activity feed.
 *
 * The summary keeps the title and the amount, as a decimal string, so that the row still says what the expense was
 * once the purge of the tombstones removes its data; an edit also names the changed fields.
 *
 * @param expense - Expense as it stands after the write; the deleted version for a delete.
 * @param op - Whether the expense was written or deleted.
 * @param context - Actor and time of the write.
 * @param fields - Fields changed by an edit, named as in the API; left out for a creation or a delete.
 * @returns The row, for the log helper to number and write.
 */
export function expenseLogEntry(
  expense: LoggedExpense,
  op: LogEntry["op"],
  context: LogContext,
  fields?: readonly string[],
): LogEntry {
  return logEntry("expense", expense.id, op, context, {
    title: expense.title,
    amountMinor: String(expense.amountMinor),
    ...(fields === undefined ? {} : { fields }),
  });
}
