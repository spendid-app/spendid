import type { Category, Expense, Participant } from "@spendid/client";
import type { ColumnSort } from "../sorting/columnSort";
import { isReimbursement } from "./expenseList";

/** The columns that can order the expenses, in the order of the table. */
export const EXPENSE_SORT_COLUMNS = ["title", "amount", "payers", "category", "date"] as const;

/** A column that can order the expenses. */
export type ExpenseSortColumn = (typeof EXPENSE_SORT_COLUMNS)[number];

/** The order of the expenses. */
export type ExpenseSort = ColumnSort<ExpenseSortColumn>;

/** The order of the list while no column was chosen: the newest day first. */
export const DEFAULT_EXPENSE_SORT: ExpenseSort = { id: "date", desc: true };

/** What a group gives to the order of its expenses. */
export interface ExpenseSortContext {
  readonly participants: readonly Participant[];
  readonly categories: readonly Category[];
  readonly locale: string;
}

/** What a column compares of an expense. */
interface SortKey {
  /** Zero for a value to compare; the others come after them whichever way, the smallest first. */
  readonly last: number;
  readonly value: string | number;
}

/**
 * The order that a click on the header of a column gives.
 *
 * A column goes from ascending to descending, then back to the default order. The date is that order already, so its
 * header only turns it around.
 */
export function nextExpenseSort(current: ExpenseSort | undefined, column: ExpenseSortColumn): ExpenseSort | undefined {
  const { id, desc } = current ?? DEFAULT_EXPENSE_SORT;

  if (column === DEFAULT_EXPENSE_SORT.id) {
    return id === column && desc ? { id: column, desc: false } : undefined;
  }

  if (id !== column) {
    return { id: column, desc: false };
  }

  return desc ? undefined : { id: column, desc: true };
}

/** Makes what a column compares of each expense. */
function keyReader(column: ExpenseSortColumn, context: ExpenseSortContext): (expense: Expense) => SortKey {
  const names = new Map(context.participants.map(({ id, name }) => [id, name]));
  const categories = new Map(context.categories.map(({ id, name }) => [id, name]));

  switch (column) {
    case "title":
      return ({ title }) => ({ last: 0, value: title });
    case "amount":
      return ({ amountMinor }) => ({ last: 0, value: amountMinor });
    case "payers":
      return ({ payers }) => ({
        last: 0,
        value: payers.map(({ participantId }) => names.get(participantId) ?? "").join("\n"),
      });
    case "category":
      return (expense) => {
        if (isReimbursement(expense)) {
          return { last: 2, value: "" };
        }

        const name = categories.get(expense.categoryId ?? "");

        return name === undefined ? { last: 1, value: "" } : { last: 0, value: name };
      };
    case "date":
      return ({ date }) => ({ last: 0, value: Date.parse(date) });
    default:
      return () => ({ last: 0, value: 0 });
  }
}

/**
 * Orders the expenses of a group by a column.
 *
 * The expenses that a column does not tell apart keep their order. Those without a category come after the others
 * whichever way, then the reimbursements.
 *
 * @param expenses - Expenses in the default order.
 */
export function sortExpenses(
  expenses: readonly Expense[],
  { id, desc }: ExpenseSort,
  context: ExpenseSortContext,
): Expense[] {
  const { compare } = new Intl.Collator(context.locale, { sensitivity: "base", numeric: true });
  const keyOf = keyReader(id, context);
  const direction = desc ? -1 : 1;

  function compareValues(a: SortKey["value"], b: SortKey["value"]): number {
    return typeof a === "number" && typeof b === "number" ? a - b : compare(String(a), String(b));
  }

  return expenses
    .map((expense) => ({ expense, key: keyOf(expense) }))
    .toSorted((a, b) => a.key.last - b.key.last || direction * compareValues(a.key.value, b.key.value))
    .map(({ expense }) => expense);
}
