import type { LocationQuery } from "vue-router";
import { isOneOf, listValue, SEARCH_PARAMETER, valueOf, valuesOf } from "../../lib/addressQuery";
import type { ColumnSort } from "./sorting";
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
const PARAMETERS = {
  search: SEARCH_PARAMETER,
  currencies: "currency",
  balance: "balance",
  role: "role",
  sorting: "sort",
} as const;

/** The query parameters that the overview owns. */
export const OVERVIEW_PARAMETERS: readonly string[] = Object.values(PARAMETERS);

const DIRECTION_SEPARATOR = ":";
const DIRECTIONS = ["asc", "desc"] as const;
const CURRENCY_CODE = /^[A-Z]{3}$/u;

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
  const currencies = valuesOf(query, PARAMETERS.currencies);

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
    query[PARAMETERS.currencies] = listValue(filters.currencies);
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
