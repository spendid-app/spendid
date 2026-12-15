import type { GroupListItem } from "@spendid/client";

/** What the account is owed and owes in one currency, over all its groups, in minor units as decimal strings. */
export interface CurrencyTotals {
  currency: string;
  owedMinor: string;
  oweMinor: string;
}

/** Sums of one currency while they are added. */
interface RunningTotals {
  owed: bigint;
  owe: bigint;
}

/**
 * Adds the balances of the account over its groups, one total per currency.
 *
 *
 * Amounts of different currencies are never added together.
 * A positive balance counts in what the account is owed, a negative one in what it owes. The sums are exact whatever
 * their size, as the balances are decimal strings.
 *
 * @param groups - Groups of the account, each with its balance in its own currency.
 * @returns One entry per currency, in the order the currencies first appear.
 */
export function totalsByCurrency(groups: readonly GroupListItem[]): CurrencyTotals[] {
  const totals = new Map<string, RunningTotals>();

  for (const group of groups) {
    const balance = BigInt(group.summary.balanceMinor);
    const total = totals.get(group.currencyCode) ?? { owed: 0n, owe: 0n };

    if (balance > 0n) {
      total.owed += balance;
    } else {
      total.owe += balance;
    }

    totals.set(group.currencyCode, total);
  }

  return [...totals].map(([currency, { owed, owe }]) => ({
    currency,
    owedMinor: owed.toString(),
    oweMinor: owe.toString(),
  }));
}

/** Folds a text for a search: lower case, accents left out, so that "lea" finds "Léa". */
function searchForm(text: string, locale: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase(locale);
}

/** Which balances a filter keeps: any, what I am owed, what I owe, or the settled ones. */
export type BalanceFilter = "all" | "owed" | "owe" | "settled";

/** What the filters of the group list keep; `all` lets everything through. */
export interface GroupFilters {
  search: string;
  /** ISO 4217 codes of the currencies to keep; none keeps every currency. */
  currencies: string[];
  balance: BalanceFilter;
  /** My role in the group to keep, or `all`. */
  role: string;
}

/** The filters that keep every group. */
export const NO_FILTERS: GroupFilters = { search: "", currencies: [], balance: "all", role: "all" };

/** Whether any filter narrows the list. */
export function isFiltering(filters: GroupFilters): boolean {
  return (
    filters.search.trim() !== "" || filters.currencies.length > 0 || filters.balance !== "all" || filters.role !== "all"
  );
}

function matchesBalance(group: GroupListItem, balance: BalanceFilter): boolean {
  const minor = BigInt(group.summary.balanceMinor);

  switch (balance) {
    case "owed":
      return minor > 0n;
    case "owe":
      return minor < 0n;
    case "settled":
      return minor === 0n;
    case "all":
      return true;
    default:
      return true;
  }
}

/**
 * Keeps the groups that match every filter.
 *
 * The filters are the search in the title, whatever its case and accents, the currency, the sign of my balance and my
 * role.
 *
 * @param groups - Groups to filter.
 * @param filters - What to keep; a blank search keeps every title.
 * @param locale - Locale of the display, for the case of the letters of the search.
 */
export function filterGroups(groups: readonly GroupListItem[], filters: GroupFilters, locale: string): GroupListItem[] {
  const needle = searchForm(filters.search.trim(), locale);

  return groups.filter(
    (group) =>
      searchForm(group.title, locale).includes(needle) &&
      (filters.currencies.length === 0 || filters.currencies.includes(group.currencyCode)) &&
      (filters.role === "all" || group.role === filters.role) &&
      matchesBalance(group, filters.balance),
  );
}

/** Number of groups each option of the filters keeps, over all the groups of the account. */
export interface GroupCounts {
  currencies: Map<string, number>;
  balances: Record<BalanceFilter, number>;
  roles: Map<string, number>;
}

function increment(counts: Map<string, number>, key: string): void {
  counts.set(key, (counts.get(key) ?? 0) + 1);
}

/** Counts the groups of every option of the filters: each currency, each balance and each role. */
export function countGroupsBy(groups: readonly GroupListItem[]): GroupCounts {
  const counts: GroupCounts = {
    currencies: new Map(),
    balances: { all: groups.length, owed: 0, owe: 0, settled: 0 },
    roles: new Map(),
  };

  for (const group of groups) {
    increment(counts.currencies, group.currencyCode);
    increment(counts.roles, group.role);

    for (const balance of ["owed", "owe", "settled"] as const) {
      if (matchesBalance(group, balance)) {
        counts.balances[balance] += 1;
      }
    }
  }

  return counts;
}

/** Number of filters of the panel that narrow the list: the currencies, the balance and the role. */
export function panelFilterCount(filters: GroupFilters): number {
  return [filters.currencies.length > 0, filters.balance !== "all", filters.role !== "all"].filter(Boolean).length;
}
