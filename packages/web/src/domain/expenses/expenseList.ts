import type { Expense } from "@spendid/client";

/** The heading of a day in the list of expenses. */
export interface DayRow {
  readonly kind: "day";
  /** Calendar date of the expenses under it (`2026-12-05`). */
  readonly date: string;
  /** What the day spent, without the reimbursements, in minor units as a decimal string. */
  readonly spentMinor: string;
}

/** An expense in the list, under the heading of its day when the date orders it. */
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

/** Adds what each day spent: its expenses without the reimbursements, exact beyond what a number holds. */
function spentByDay(expenses: readonly Expense[]): Map<string, bigint> {
  const spent = new Map<string, bigint>();

  for (const expense of expenses) {
    if (!isReimbursement(expense)) {
      spent.set(expense.date, (spent.get(expense.date) ?? 0n) + BigInt(expense.amountMinor));
    }
  }

  return spent;
}

/** Gives the rows of expenses that are not ordered by date, which have no day to go under. */
export function rowsWithoutDays(expenses: readonly Expense[]): ExpenseListRow[] {
  return expenses.map((expense) => ({ kind: "expense", expense }));
}

/**
 * Puts a heading before the expenses of each day, with what the day spent.
 *
 * @param expenses - Expenses ordered by date, so that those of a day follow each other.
 * @returns The rows, the expenses in their order.
 */
export function rowsByDay(expenses: readonly Expense[]): ExpenseListRow[] {
  const spent = spentByDay(expenses);
  const rows: ExpenseListRow[] = [];
  let day: string | undefined;

  for (const expense of expenses) {
    if (expense.date !== day) {
      day = expense.date;
      rows.push({ kind: "day", date: day, spentMinor: (spent.get(day) ?? 0n).toString() });
    }

    rows.push({ kind: "expense", expense });
  }

  return rows;
}
