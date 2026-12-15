import type { LocationQuery, LocationQueryRaw } from "vue-router";
import type { ColumnSort } from "./components/home/sorting";
import {
  BALANCE_FILTERS,
  GROUP_ROLES,
  NO_FILTERS,
  SORT_COLUMNS,
  type BalanceFilter,
  type GroupFilters,
} from "./groupList";

/** What the address of the overview keeps: how its groups are filtered and ordered. */
export interface OverviewState {
  filters: GroupFilters;
  sorting: ColumnSort[];
}

/** Names of the query parameters of the overview. */
const PARAMETERS = { search: "q", currencies: "currency", balance: "balance", role: "role", sorting: "sort" } as const;

const LIST_SEPARATOR = ",";
const DIRECTION_SEPARATOR = ":";
const DIRECTIONS = ["asc", "desc"] as const;
const CURRENCY_CODE = /^[A-Z]{3}$/u;

function isOneOf<T extends string>(values: readonly T[], value: string): value is T {
  return values.some((candidate) => candidate === value);
}

function valueOf(query: LocationQuery, parameter: string): string {
  const value = query[parameter];

  return (Array.isArray(value) ? value[0] : value) ?? "";
}

function balanceOf(value: string): BalanceFilter {
  return isOneOf(BALANCE_FILTERS, value) ? value : NO_FILTERS.balance;
}

function sortingOf(value: string): ColumnSort[] {
  const [column = "", direction = ""] = value.split(DIRECTION_SEPARATOR);

  if (!isOneOf(SORT_COLUMNS, column) || !isOneOf(DIRECTIONS, direction)) {
    return [];
  }

  return [{ id: column, desc: direction === "desc" }];
}

/**
 * Reads the filters and the sorting from the query of an address.
 *
 * A parameter that is missing or does not hold a known value leaves its filter or the sorting unset.
 */
export function readOverviewState(query: LocationQuery): OverviewState {
  const role = valueOf(query, PARAMETERS.role);
  const currencies = valueOf(query, PARAMETERS.currencies).split(LIST_SEPARATOR);

  return {
    filters: {
      search: valueOf(query, PARAMETERS.search),
      currencies: currencies.filter((code) => CURRENCY_CODE.test(code)),
      balance: balanceOf(valueOf(query, PARAMETERS.balance)),
      role: isOneOf(GROUP_ROLES, role) ? role : NO_FILTERS.role,
    },
    sorting: sortingOf(valueOf(query, PARAMETERS.sorting)),
  };
}

/** Writes the filters and the sorting as query parameters, without those that are unset. */
export function overviewQueryOf({ filters, sorting }: OverviewState): Record<string, string> {
  const query: Record<string, string> = {};
  const search = filters.search.trim();
  const sort = sorting.at(0);

  if (search !== "") {
    query[PARAMETERS.search] = search;
  }

  if (filters.currencies.length > 0) {
    query[PARAMETERS.currencies] = filters.currencies.join(LIST_SEPARATOR);
  }

  if (filters.balance !== NO_FILTERS.balance) {
    query[PARAMETERS.balance] = filters.balance;
  }

  if (filters.role !== NO_FILTERS.role) {
    query[PARAMETERS.role] = filters.role;
  }

  if (sort !== undefined) {
    query[PARAMETERS.sorting] = [sort.id, sort.desc ? "desc" : "asc"].join(DIRECTION_SEPARATOR);
  }

  return query;
}

/** Puts the filters and the sorting in a query, in place of the ones it held; its other parameters are kept. */
export function withOverviewState(query: LocationQuery, state: OverviewState): LocationQueryRaw {
  const owned = new Set<string>(Object.values(PARAMETERS));
  const others = Object.fromEntries(Object.entries(query).filter(([parameter]) => !owned.has(parameter)));

  return { ...others, ...overviewQueryOf(state) };
}
