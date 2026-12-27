import type { Expense } from "@spendid/client";
import { covers, type ExpensePeriod } from "./expensePeriods";

/** The heading of a period in the list of expenses. */
export interface PeriodRow extends ExpensePeriod {
  readonly kind: "period";
  /** What the period spent, without the reimbursements, in minor units as a decimal string. */
  readonly spentMinor: string;
}

/** An expense in the list, under the heading of its period when the date orders it. */
interface EntryRow {
  readonly kind: "expense";
  readonly expense: Expense;
}

/** A row of the list of expenses. */
export type ExpenseListRow = PeriodRow | EntryRow;

/** Tells a row of the list from the others, `""` for none. */
export function expenseRowKey(row: ExpenseListRow | undefined): string {
  if (row === undefined) {
    return "";
  }

  return row.kind === "period" ? row.first : row.expense.id;
}

/** The expenses of a period. */
interface PeriodGroup {
  readonly period: ExpensePeriod;
  readonly expenses: Expense[];
}

/** Whether an entry of a group is a reimbursement, which is not spent money and has no category. */
export function isReimbursement(expense: Expense): boolean {
  return expense.type === "reimbursement";
}

/** Adds what expenses spent: their amounts without the reimbursements, exact beyond what a number holds. */
function spentBy(expenses: readonly Expense[]): bigint {
  return expenses.reduce(
    (spent, expense) => (isReimbursement(expense) ? spent : spent + BigInt(expense.amountMinor)),
    0n,
  );
}

/** Gives the rows of expenses that are not ordered by date, which have no period to go under. */
export function rowsWithoutPeriods(expenses: readonly Expense[]): ExpenseListRow[] {
  return expenses.map((expense) => ({ kind: "expense", expense }));
}

/**
 * Puts a heading before the expenses of each period, with what the period spent.
 *
 * @param expenses - Expenses ordered by date, either way, so that those of a period follow each other.
 * @param periodOf - Finds the period of a calendar date.
 * @returns The rows, the expenses in their order.
 */
export function rowsByPeriod(
  expenses: readonly Expense[],
  periodOf: (date: string) => ExpensePeriod,
): ExpenseListRow[] {
  const groups: PeriodGroup[] = [];

  for (const expense of expenses) {
    const group = groups.at(-1);

    if (group !== undefined && covers(group.period, expense.date)) {
      group.expenses.push(expense);
    } else {
      groups.push({ period: periodOf(expense.date), expenses: [expense] });
    }
  }

  const rows: ExpenseListRow[] = [];

  for (const { period, expenses: covered } of groups) {
    rows.push({ kind: "period", first: period.first, last: period.last, spentMinor: spentBy(covered).toString() });

    for (const expense of covered) {
      rows.push({ kind: "expense", expense });
    }
  }

  return rows;
}
