import { endOfMonth, endOfYear, parseDate, startOfMonth, startOfYear } from "@internationalized/date";
import type { Category, Expense, Participant } from "@spendid/client";
import { foldText } from "../../lib/searchText";

/** Values of the filter of the period, in the order it offers them. */
export const PERIODS = ["all", "thisMonth", "lastMonth", "thisYear", "custom"] as const;

/** The days a filter keeps: all of them, some around today, or those between two dates to choose. */
export type Period = (typeof PERIODS)[number];

/** Value of the category filter that keeps the expenses without a category. */
export const NO_CATEGORY = "none";

/** Value of the category filter that keeps the reimbursements, which have no category. */
export const REIMBURSEMENTS = "reimbursement";

/** What the filters of the expenses keep. */
export interface ExpenseFilters {
  search: string;
  /** Identifiers of categories, {@link NO_CATEGORY} or {@link REIMBURSEMENTS}; none keeps every expense. */
  categories: string[];
  /** Participants who paid the expense or share it, any of them; none keeps every expense. */
  participants: string[];
  period: Period;
  /** First day of a custom period (`2026-12-05`), empty without one. */
  since: string;
  /** Last day of a custom period, itself kept, empty without one. */
  until: string;
}

/** The filters that keep every expense. */
export const NO_EXPENSE_FILTERS: ExpenseFilters = {
  search: "",
  categories: [],
  participants: [],
  period: "all",
  since: "",
  until: "",
};

/** Someone an expense names, as a payer or in its shares. */
interface Named {
  readonly participantId: string;
}

/** What the filters read of an expense, whether the local copy or the form gives it. */
export interface FilterableExpense {
  readonly type: Expense["type"];
  readonly title: string;
  readonly description?: string | null;
  readonly date: string;
  readonly categoryId?: string | null;
  readonly payers: readonly Named[];
  readonly shares: readonly Named[];
}

/** What a group gives to the filters of its expenses. */
export interface ExpenseFilterContext {
  readonly participants: readonly Participant[];
  readonly categories: readonly Category[];
  readonly locale: string;
  /** What the list calls a reimbursement, in place of a category. */
  readonly reimbursementLabel: string;
  /** Gives the current day (`2026-12-05`). */
  readonly today: () => string;
}

/** Number of expenses each option of the filters would keep, the other filters being applied. */
interface ExpenseCounts {
  categories: ReadonlyMap<string, number>;
  participants: ReadonlyMap<string, number>;
  periods: ReadonlyMap<Period, number>;
}

/** Applies filters to the expenses of a group. */
export interface ExpenseFilter {
  /** Keeps the expenses that match every filter, in their order. */
  filter: <Kept extends FilterableExpense>(expenses: readonly Kept[], filters: ExpenseFilters) => Kept[];
  /**
   * Counts the expenses of every option of the filters.
   *
   * The count of an option holds the expenses that the other filters keep, so it is how many the list would show with
   * that option alone.
   */
  count: (expenses: readonly FilterableExpense[], filters: ExpenseFilters) => ExpenseCounts;
}

/** The first and the last days of a period, each empty when nothing bounds it. */
type PeriodBounds = Pick<ExpenseFilters, "since" | "until">;

/** The value of the category filter that keeps an expense. */
export function categoryKeyOf({ type, categoryId }: FilterableExpense): string {
  return type === "reimbursement" ? REIMBURSEMENTS : (categoryId ?? NO_CATEGORY);
}

/** Who an expense names, each once: those who paid it and those who share it. */
export function participantsOf({ payers, shares }: FilterableExpense): Set<string> {
  return new Set([...payers, ...shares].map(({ participantId }) => participantId));
}

/** The days of a period, both dates of a custom one being put in their order. */
export function boundsOf({ period, since, until }: ExpenseFilters, today: string): PeriodBounds {
  const day = parseDate(today);
  const lastMonth = day.subtract({ months: 1 });

  switch (period) {
    case "thisMonth":
      return { since: startOfMonth(day).toString(), until: endOfMonth(day).toString() };
    case "lastMonth":
      return { since: startOfMonth(lastMonth).toString(), until: endOfMonth(lastMonth).toString() };
    case "thisYear":
      return { since: startOfYear(day).toString(), until: endOfYear(day).toString() };
    case "custom":
      return since !== "" && until !== "" && since > until ? { since: until, until: since } : { since, until };
    case "all":
      return { since: "", until: "" };
    default:
      return { since: "", until: "" };
  }
}

/** Whether the filter of the period narrows the list, which a custom one without any date does not. */
export function hasPeriod({ period, since, until }: ExpenseFilters): boolean {
  return period !== "all" && (period !== "custom" || since !== "" || until !== "");
}

/** Number of filters of the panel that narrow the list: the categories, the participants and the period. */
export function expenseFilterCount(filters: ExpenseFilters): number {
  return [filters.categories.length > 0, filters.participants.length > 0, hasPeriod(filters)].filter(Boolean).length;
}

/** Whether anything narrows the list, the search included. */
export function isFilteringExpenses(filters: ExpenseFilters): boolean {
  return filters.search.trim() !== "" || expenseFilterCount(filters) > 0;
}

/**
 * Leaves out what the group does not have, such as a category that another member deleted.
 *
 * It would otherwise hide every expense without a name to show for it.
 */
export function knownFilters(
  filters: ExpenseFilters,
  { categories, participants }: Pick<ExpenseFilterContext, "categories" | "participants">,
): ExpenseFilters {
  const categoryKeys = new Set([NO_CATEGORY, REIMBURSEMENTS, ...categories.map(({ id }) => id)]);
  const participantIds = new Set(participants.map(({ id }) => id));

  return {
    ...filters,
    categories: filters.categories.filter((key) => categoryKeys.has(key)),
    participants: filters.participants.filter((id) => participantIds.has(id)),
  };
}

function increment<Key>(counts: Map<Key, number>, key: Key): void {
  counts.set(key, (counts.get(key) ?? 0) + 1);
}

/**
 * Makes the filter of the expenses of a group.
 *
 * Each word of the search is looked for in the title, the description, the names of the payers and the category,
 * whatever its case and accents. The text of an expense is folded once, as a group may hold thousands of them.
 */
export function createExpenseFilter(context: ExpenseFilterContext): ExpenseFilter {
  const { participants, categories, locale, reimbursementLabel, today } = context;
  const names = new Map(participants.map(({ id, name }) => [id, name]));
  const categoryNames = new Map(categories.map(({ id, name }) => [id, name]));
  const texts = new WeakMap<FilterableExpense, string>();

  function textOf(expense: FilterableExpense): string {
    const known = texts.get(expense);

    if (known !== undefined) {
      return known;
    }

    const { type, title, description, categoryId, payers } = expense;
    const kind = type === "reimbursement" ? reimbursementLabel : categoryNames.get(categoryId ?? "");
    const parts = [title, description, kind, ...payers.map(({ participantId }) => names.get(participantId))];
    const text = foldText(parts.filter((part) => typeof part === "string").join("\n"), locale);
    texts.set(expense, text);

    return text;
  }

  /** Makes the test of some filters once, rather than for each expense. */
  function testOf(filters: ExpenseFilters): (expense: FilterableExpense) => boolean {
    const words = foldText(filters.search, locale)
      .split(/\s+/u)
      .filter((word) => word !== "");
    const { since, until } = boundsOf(filters, today());
    const chosen = new Set(filters.participants);

    return (expense) => {
      const { date, payers, shares } = expense;

      return (
        (since === "" || date >= since) &&
        (until === "" || date <= until) &&
        (filters.categories.length === 0 || filters.categories.includes(categoryKeyOf(expense))) &&
        (chosen.size === 0 || [...payers, ...shares].some(({ participantId }) => chosen.has(participantId))) &&
        words.every((word) => textOf(expense).includes(word))
      );
    };
  }

  return {
    filter: (expenses, filters) => expenses.filter(testOf(filters)),

    count(expenses, filters) {
      const counts = {
        categories: new Map<string, number>(),
        participants: new Map<string, number>(),
        periods: new Map<Period, number>(),
      };

      for (const expense of expenses.filter(testOf({ ...filters, categories: [] }))) {
        increment(counts.categories, categoryKeyOf(expense));
      }

      for (const expense of expenses.filter(testOf({ ...filters, participants: [] }))) {
        for (const id of participantsOf(expense)) {
          increment(counts.participants, id);
        }
      }

      for (const period of PERIODS) {
        counts.periods.set(period, expenses.filter(testOf({ ...filters, period })).length);
      }

      return counts;
    },
  };
}
