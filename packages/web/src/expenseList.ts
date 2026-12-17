import type { Expense } from "@spendid/client";

/** The heading of a day in the list of expenses. */
interface DayRow {
  readonly kind: "day";
  /** Calendar date of the expenses under it (`2026-12-05`). */
  readonly date: string;
}

/** An expense in the list, under the heading of its day. */
interface EntryRow {
  readonly kind: "expense";
  readonly expense: Expense;
}

/** A row of the list of expenses. */
export type ExpenseListRow = DayRow | EntryRow;

/** Whether an entry of a group is a reimbursement, which is not spent money and has no category. */
export function isReimbursement(expense: Expense): boolean {
  return expense.type === "reimbursement";
}

/**
 * Puts a heading before the expenses of each day.
 *
 * @param expenses - Expenses ordered by date, so that those of a day follow each other.
 * @returns The rows, the expenses in their order.
 */
export function rowsByDay(expenses: readonly Expense[]): ExpenseListRow[] {
  const rows: ExpenseListRow[] = [];
  let day: string | undefined;

  for (const expense of expenses) {
    if (expense.date !== day) {
      day = expense.date;
      rows.push({ kind: "day", date: day });
    }

    rows.push({ kind: "expense", expense });
  }

  return rows;
}

/**
 * Adds what a group spent: its expenses without the reimbursements.
 *
 * @returns The total in minor units, as a decimal string: it can exceed what a number holds exactly.
 */
export function totalSpentMinor(expenses: readonly Expense[]): string {
  const total = expenses.reduce(
    (sum, expense) => (isReimbursement(expense) ? sum : sum + BigInt(expense.amountMinor)),
    0n,
  );

  return total.toString();
}
