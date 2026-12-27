import type { LocationQuery, LocationQueryRaw } from "vue-router";
import { z } from "zod";
import { isOneOf, listValue, SEARCH_PARAMETER, valueOf, valuesOf } from "../../lib/addressQuery";
import { readSort, SORT_PARAMETER, sortValue } from "../sorting/columnSort";
import {
  hasPeriod,
  NO_CATEGORY,
  NO_EXPENSE_FILTERS,
  PERIODS,
  REIMBURSEMENTS,
  type ExpenseFilters,
} from "./expenseFilters";
import { EXPENSE_SORT_COLUMNS, type ExpenseSort } from "./expenseSort";

/** What the address of a group keeps of the list of its expenses. */
export interface ExpenseListState {
  filters: ExpenseFilters;
  /** The order that the user chose, `undefined` for the default one. */
  sort: ExpenseSort | undefined;
}

/** Names of the query parameters of the filters of the expenses. */
const PARAMETERS = {
  search: SEARCH_PARAMETER,
  categories: "category",
  participants: "participant",
  period: "period",
  since: "since",
  until: "until",
} as const;

const FILTER_PARAMETERS: readonly string[] = Object.values(PARAMETERS);

/** The query parameters that the list of the expenses owns. */
export const EXPENSE_LIST_PARAMETERS: readonly string[] = [...FILTER_PARAMETERS, SORT_PARAMETER];

const CALENDAR_DATE = z.iso.date();
const IDENTIFIER = z.uuid();

function isIdentifier(value: string): boolean {
  return IDENTIFIER.safeParse(value).success;
}

function dateOf(query: LocationQuery, parameter: string): string {
  return CALENDAR_DATE.safeParse(valueOf(query, parameter)).data ?? "";
}

function readFilters(query: LocationQuery): ExpenseFilters {
  const period = valueOf(query, PARAMETERS.period);
  const isCustom = period === "custom";

  return {
    search: valueOf(query, PARAMETERS.search),
    categories: valuesOf(query, PARAMETERS.categories).filter(
      (key) => key === NO_CATEGORY || key === REIMBURSEMENTS || isIdentifier(key),
    ),
    participants: valuesOf(query, PARAMETERS.participants).filter(isIdentifier),
    period: isOneOf(PERIODS, period) ? period : NO_EXPENSE_FILTERS.period,
    since: isCustom ? dateOf(query, PARAMETERS.since) : "",
    until: isCustom ? dateOf(query, PARAMETERS.until) : "",
  };
}

/** Reads the state of the list from the query of an address, leaving unset what it does not know. */
export function readExpenseListState(query: LocationQuery): ExpenseListState {
  return { filters: readFilters(query), sort: readSort(EXPENSE_SORT_COLUMNS, valueOf(query, SORT_PARAMETER)) };
}

/** Writes the state of the list as query parameters, without what is unset. */
export function expenseListQueryOf({ filters, sort }: ExpenseListState): Record<string, string> {
  const { categories, participants, period, since, until } = filters;
  const values = {
    [PARAMETERS.search]: filters.search.trim(),
    [PARAMETERS.categories]: listValue(categories),
    [PARAMETERS.participants]: listValue(participants),
    [PARAMETERS.period]: hasPeriod(filters) ? period : "",
    [PARAMETERS.since]: period === "custom" ? since : "",
    [PARAMETERS.until]: period === "custom" ? until : "",
    [SORT_PARAMETER]: sort === undefined ? "" : sortValue(sort),
  };

  return Object.fromEntries(Object.entries(values).filter(([, value]) => value !== ""));
}

/** What a link to another section of the group keeps of a query, so that the list is the same on the way back. */
export function keptListQuery(query: LocationQuery): LocationQueryRaw {
  return Object.fromEntries(Object.entries(query).filter(([parameter]) => EXPENSE_LIST_PARAMETERS.includes(parameter)));
}

/** A query without the filters of the expenses, which keeps their order and what the page adds. */
export function withoutFilters(query: LocationQueryRaw): LocationQueryRaw {
  return Object.fromEntries(Object.entries(query).filter(([parameter]) => !FILTER_PARAMETERS.includes(parameter)));
}
