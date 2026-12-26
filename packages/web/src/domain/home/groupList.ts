import type { GroupListItem } from "@spendid/client";

/** What the account is owed and owes in one currency, over all its groups, in minor units as decimal strings. */
export interface CurrencyTotals {
  currency: string;
  owedMinor: string;
  oweMinor: string;
  /** Number of groups whose balance makes up what the account is owed. */
  owedCount: number;
  /** Number of groups whose balance makes up what the account owes. */
  oweCount: number;
}

/** Sums of one currency while they are added. */
interface RunningTotals {
  owed: bigint;
  owe: bigint;
  owedCount: number;
  oweCount: number;
}

/**
 * Adds the balances of the account over its groups, one total per currency.
 *
 * Amounts of different currencies are never added together. A group where the account is no participant counts in none.
 * A positive balance counts in what the account is owed, a negative one in what it owes. The sums are exact whatever
 * their size, as the balances are decimal strings.
 *
 * @param groups - Groups of the account, each with its balance in its own currency.
 * @returns One entry per currency, in the order the currencies first appear.
 */
export function totalsByCurrency(groups: readonly GroupListItem[]): CurrencyTotals[] {
  const totals = new Map<string, RunningTotals>();

  for (const group of groups) {
    if (group.summary.balanceMinor === null) {
      continue;
    }

    const balance = BigInt(group.summary.balanceMinor);
    const total = totals.get(group.currencyCode) ?? { owed: 0n, owe: 0n, owedCount: 0, oweCount: 0 };

    if (balance > 0n) {
      total.owed += balance;
      total.owedCount += 1;
    } else if (balance < 0n) {
      total.owe += balance;
      total.oweCount += 1;
    }

    totals.set(group.currencyCode, total);
  }

  return [...totals].map(([currency, { owed, owe, owedCount, oweCount }]) => ({
    currency,
    owedMinor: owed.toString(),
    oweMinor: owe.toString(),
    owedCount,
    oweCount,
  }));
}

/** Folds a text for a search: lower case, accents left out, so that "lea" finds "Léa". */
function searchForm(text: string, locale: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase(locale);
}

/** Values of the balance filter, in the order it offers them. */
export const BALANCE_FILTERS = ["all", "owed", "owe", "settled"] as const;

/** Which balances a filter keeps: any, what I am owed, what I owe, or the settled ones. */
export type BalanceFilter = (typeof BALANCE_FILTERS)[number];

/** Roles a member can have in a group, in the order the role filter offers them. */
export const GROUP_ROLES = ["owner", "member"] as const;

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

/** Whether a balance filter keeps a group; one where I am no participant has no balance, and only matches `all`. */
function matchesBalance({ summary }: GroupListItem, balance: BalanceFilter): boolean {
  if (summary.balanceMinor === null) {
    return balance === "all";
  }

  const minor = BigInt(summary.balanceMinor);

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

/** Number of groups each option of the filters would keep, the other filters being applied. */
export interface GroupCounts {
  currencies: Map<string, number>;
  balances: Record<BalanceFilter, number>;
  roles: Map<string, number>;
}

function increment(counts: Map<string, number>, key: string): void {
  counts.set(key, (counts.get(key) ?? 0) + 1);
}

/**
 * Counts the groups of every option of the filters: each currency, each balance and each role.
 *
 * The count of an option holds the groups that the other filters keep, so it is the number of groups the list would
 * show when the option is chosen. The filter of the option's own kind does not count, or choosing another option of
 * it would always show zero.
 *
 * @param groups - Every group of the account.
 * @param filters - The filters in force.
 * @param locale - Locale of the display, for the search.
 */
export function countGroupsBy(groups: readonly GroupListItem[], filters: GroupFilters, locale: string): GroupCounts {
  const counts: GroupCounts = {
    currencies: new Map(),
    balances: { all: 0, owed: 0, owe: 0, settled: 0 },
    roles: new Map(),
  };

  for (const group of filterGroups(groups, { ...filters, currencies: [] }, locale)) {
    increment(counts.currencies, group.currencyCode);
  }

  for (const group of filterGroups(groups, { ...filters, balance: "all" }, locale)) {
    counts.balances.all += 1;

    for (const balance of ["owed", "owe", "settled"] as const) {
      if (matchesBalance(group, balance)) {
        counts.balances[balance] += 1;
      }
    }
  }

  for (const group of filterGroups(groups, { ...filters, role: "all" }, locale)) {
    increment(counts.roles, group.role);
  }

  return counts;
}

/** Number of filters of the panel that narrow the list: the currencies, the balance and the role. */
export function panelFilterCount(filters: GroupFilters): number {
  return [filters.currencies.length > 0, filters.balance !== "all", filters.role !== "all"].filter(Boolean).length;
}

/** Columns of the group table that can order the rows. */
export const SORT_COLUMNS = ["title", "participants", "totalSpent", "balance", "lastActivity"] as const;

/** A column of the group table that can order the rows. */
export type SortColumn = (typeof SORT_COLUMNS)[number];

/** Columns that hold an amount, which only compare within one currency. */
export const AMOUNT_COLUMNS: ReadonlySet<SortColumn> = new Set(["totalSpent", "balance"]);

/**
 * Tells which columns can order the given groups.
 *
 * Amounts of different currencies do not compare, so the amount columns only sort a list in one currency.
 */
export function sortableColumns(groups: readonly GroupListItem[]): SortColumn[] {
  const single = new Set(groups.map((group) => group.currencyCode)).size <= 1;

  return SORT_COLUMNS.filter((column) => single || !AMOUNT_COLUMNS.has(column));
}
