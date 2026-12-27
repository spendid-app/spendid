import type { Category, Expense } from "@spendid/client";
import { describe, expect, test } from "vitest";
import {
  boundsOf,
  createExpenseFilter,
  expenseFilterCount,
  isFilteringExpenses,
  knownFilters,
  NO_CATEGORY,
  NO_EXPENSE_FILTERS,
  REIMBURSEMENTS,
  type ExpenseFilters,
} from "../../domain/expenses/expenseFilters";
import {
  expenseListQueryOf,
  keptListQuery,
  readExpenseListState,
  type ExpenseListState,
} from "../../domain/expenses/expenseQuery";
import { ANA, BEN, CHLOE, expenseOf, reimbursementOf, RESTAURANT } from "../support/expenses";

const TRANSPORT: Category = { ...RESTAURANT, id: "01900000-0000-7000-8000-cccc00000002", name: "Transport" };
const TODAY = "2026-03-31";

const dinner = expenseOf(1, { title: "Dîner au port", description: "Last evening at Léo’s", date: "2026-03-10" });
const fuel = expenseOf(2, {
  title: "Fuel",
  date: "2026-02-28",
  categoryId: TRANSPORT.id,
  payers: [{ participantId: CHLOE.id, amountMinor: 9000 }],
  shares: [{ participantId: CHLOE.id, shareMinor: 9000 }],
});
const gift = expenseOf(3, {
  title: "Gift",
  date: "2025-12-31",
  categoryId: null,
  payers: [{ participantId: BEN.id, amountMinor: 9000 }],
  shares: [{ participantId: CHLOE.id, shareMinor: 9000 }],
});
const paidBack = { ...reimbursementOf(4, 3000), date: "2026-04-30" };
const EXPENSES = [paidBack, dinner, fuel, gift];

const { filter, count } = createExpenseFilter({
  participants: [ANA, BEN, CHLOE],
  categories: [RESTAURANT, TRANSPORT],
  locale: "en-US",
  reimbursementLabel: "Reimbursement",
  today: () => TODAY,
});

function filtersOf(change: Partial<ExpenseFilters>): ExpenseFilters {
  return { ...NO_EXPENSE_FILTERS, ...change };
}

function found(change: Partial<ExpenseFilters>): Expense[] {
  return filter(EXPENSES, filtersOf(change));
}

describe("search of the expenses", () => {
  test.each([
    ["the title, whatever its accents and its case", "DINER", [dinner]],
    ["the description", "evening", [dinner]],
    ["a curly apostrophe from a straight one", "leo's", [dinner]],
    ["a payer", "chloe", [fuel]],
    ["the category", "transp", [fuel]],
    ["the reimbursements", "reimbursement", [paidBack]],
    ["words that are in different fields", "ana  restaurant", [dinner]],
    ["nothing when a word is missing", "ana transport", []],
    ["everything for a blank", "   ", EXPENSES],
  ])("finds %s", (_case, search, expected) => {
    expect(found({ search })).toEqual(expected);
  });

  test("does not find who shares the expense without paying it", () => {
    expect(found({ search: "ben" })).toEqual([paidBack, gift]);
  });
});

describe("filters of the expenses", () => {
  test("keep any of the categories, the expenses without one and the reimbursements", () => {
    expect(found({ categories: [TRANSPORT.id] })).toEqual([fuel]);
    expect(found({ categories: [TRANSPORT.id, NO_CATEGORY] })).toEqual([fuel, gift]);
    expect(found({ categories: [REIMBURSEMENTS] })).toEqual([paidBack]);
  });

  test("keep the expenses that any of the participants paid or shares", () => {
    expect(found({ participants: [BEN.id] })).toEqual([paidBack, dinner, gift]);
    expect(found({ participants: [ANA.id, CHLOE.id] })).toEqual(EXPENSES);
  });

  test("combine with each other and with the search", () => {
    const filters = { participants: [CHLOE.id], period: "thisYear", search: "e" } as const;

    expect(found({ ...filters, participants: [...filters.participants] })).toEqual([dinner, fuel]);
    expect(found({ ...filters, participants: [CHLOE.id], categories: [RESTAURANT.id] })).toEqual([dinner]);
  });

  test.each([
    ["thisMonth", TODAY, { since: "2026-03-01", until: "2026-03-31" }],
    ["lastMonth", TODAY, { since: "2026-02-01", until: "2026-02-28" }],
    ["lastMonth", "2026-01-15", { since: "2025-12-01", until: "2025-12-31" }],
    ["thisYear", TODAY, { since: "2026-01-01", until: "2026-12-31" }],
  ] as const)("bound %s on %s", (period, today, bounds) => {
    expect(boundsOf(filtersOf({ period }), today)).toEqual(bounds);
  });

  test("keep both days of a custom period, open on the side without a date", () => {
    expect(found({ period: "custom", since: "2026-02-28", until: "2026-03-10" })).toEqual([dinner, fuel]);
    expect(found({ period: "custom", since: "2026-03-10" })).toEqual([paidBack, dinner]);
    expect(found({ period: "custom", until: "2026-02-28" })).toEqual([fuel, gift]);
  });

  test("read a custom period whose dates are the wrong way round", () => {
    expect(found({ period: "custom", since: "2026-03-10", until: "2026-02-28" })).toEqual([dinner, fuel]);
  });

  test("count a custom period only once it has a date", () => {
    expect(expenseFilterCount(filtersOf({ period: "custom" }))).toBe(0);
    expect(isFilteringExpenses(filtersOf({ period: "custom" }))).toBe(false);
    expect(expenseFilterCount(filtersOf({ period: "custom", until: TODAY, categories: [NO_CATEGORY] }))).toBe(2);
  });

  test("forget the categories and the participants that the group no longer has", () => {
    const group = { categories: [RESTAURANT], participants: [ANA] };
    const filters = filtersOf({
      categories: [TRANSPORT.id, RESTAURANT.id, NO_CATEGORY],
      participants: [BEN.id, ANA.id],
    });

    expect(knownFilters(filters, group)).toEqual({
      ...filters,
      categories: [RESTAURANT.id, NO_CATEGORY],
      participants: [ANA.id],
    });
  });
});

describe("numbers of the options", () => {
  test("say how many expenses each option would show with the other filters", () => {
    const counts = count(EXPENSES, filtersOf({ categories: [RESTAURANT.id], period: "thisYear" }));

    expect(Object.fromEntries(counts.categories)).toEqual({
      [RESTAURANT.id]: 1,
      [TRANSPORT.id]: 1,
      [REIMBURSEMENTS]: 1,
    });
    expect(Object.fromEntries(counts.participants)).toEqual({ [ANA.id]: 1, [BEN.id]: 1, [CHLOE.id]: 1 });
    expect(counts.periods.get("all")).toBe(1);
    expect(counts.periods.get("lastMonth")).toBe(0);
  });
});

describe("address of the list", () => {
  const every = filtersOf({
    search: "port",
    categories: [RESTAURANT.id, NO_CATEGORY, REIMBURSEMENTS],
    participants: [ANA.id, BEN.id],
    period: "custom",
    since: "2026-03-01",
    until: "2026-03-10",
  });

  test("gives back the filters and the order it was written from", () => {
    const state: ExpenseListState = { filters: every, sort: { id: "payers", desc: true } };

    expect(readExpenseListState(expenseListQueryOf(state))).toEqual(state);
  });

  test("writes nothing while nothing is filtered or sorted", () => {
    const filters = filtersOf({ search: "  ", period: "custom" });

    expect(expenseListQueryOf({ filters, sort: undefined })).toEqual({});
  });

  test("ignores what it does not know", () => {
    const query = {
      category: "food,,",
      participant: "Ben",
      period: "someday",
      since: "2026-03-01",
      until: null,
      sort: "split:asc",
    };

    expect(readExpenseListState(query)).toEqual({ filters: NO_EXPENSE_FILTERS, sort: undefined });
    expect(readExpenseListState({ period: "custom", since: "2026-02-31" }).filters.since).toBe("");
  });

  test("reads a value given twice as one", () => {
    expect(readExpenseListState({ category: "none,none" }).filters.categories).toEqual([NO_CATEGORY]);
  });

  test("keeps only the filters and the order from one section to another", () => {
    expect(keptListQuery({ q: "port", dialog: "invite", sort: "title:asc" })).toEqual({ q: "port", sort: "title:asc" });
  });
});
