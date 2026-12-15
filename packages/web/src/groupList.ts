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
export type SortColumn = "title" | "participants" | "totalSpent" | "balance" | "lastActivity";

/** Which way a column orders the rows. */
type SortDirection = "asc" | "desc";

/** The order of the rows: by which column and which way. */
export interface GroupSort {
  column: SortColumn;
  direction: SortDirection;
}

/** Columns that hold an amount, which only compare within one currency. */
const AMOUNT_COLUMNS: ReadonlySet<SortColumn> = new Set(["totalSpent", "balance"]);

/**
 * Tells which columns can order the given groups.
 *
 * Amounts of different currencies do not compare, so the amount columns only sort a list in one currency.
 */
export function sortableColumns(groups: readonly GroupListItem[]): SortColumn[] {
  const single = new Set(groups.map((group) => group.currencyCode)).size <= 1;

  return (["title", "participants", "totalSpent", "balance", "lastActivity"] as const).filter(
    (column) => single || !AMOUNT_COLUMNS.has(column),
  );
}

/** Next order of a column when its header is activated: ascending, then descending, then the order of the server. */
export function nextSort(current: GroupSort | undefined, column: SortColumn): GroupSort | undefined {
  if (current?.column !== column) {
    return { column, direction: "asc" };
  }

  return current.direction === "asc" ? { column, direction: "desc" } : undefined;
}

function compareBigInt(a: bigint, b: bigint): number {
  if (a === b) {
    return 0;
  }

  return a < b ? -1 : 1;
}

function activityTime(group: GroupListItem): number | undefined {
  const entry = group.summary.latestActivity;

  return entry === null ? undefined : new Date(entry.at).getTime();
}

function compareBy(a: GroupListItem, b: GroupListItem, column: SortColumn, locale: string): number {
  switch (column) {
    case "title":
      return a.title.localeCompare(b.title, locale, { sensitivity: "base" });
    case "participants":
      return a.summary.activeParticipantCount - b.summary.activeParticipantCount;
    case "totalSpent":
      return compareBigInt(BigInt(a.summary.totalSpentMinor), BigInt(b.summary.totalSpentMinor));
    case "balance":
      return compareBigInt(BigInt(a.summary.balanceMinor), BigInt(b.summary.balanceMinor));
    case "lastActivity":
      return (activityTime(a) ?? 0) - (activityTime(b) ?? 0);
    default:
      return 0;
  }
}

/**
 * Orders the groups by a column.
 *
 * A group without activity comes last in either direction. The order of equal groups is kept.
 *
 * @param groups - Groups to order.
 * @param sort - Column and direction; `undefined` keeps the order given.
 * @param locale - Locale of the display, for the order of the titles.
 */
export function sortGroups(
  groups: readonly GroupListItem[],
  sort: GroupSort | undefined,
  locale: string,
): GroupListItem[] {
  if (sort === undefined) {
    return [...groups];
  }

  const sign = sort.direction === "asc" ? 1 : -1;

  return groups.toSorted((a, b) => {
    if (sort.column === "lastActivity") {
      const [timeA, timeB] = [activityTime(a), activityTime(b)];

      if (timeA === undefined || timeB === undefined) {
        return Number(timeA === undefined) - Number(timeB === undefined);
      }
    }

    return sign * compareBy(a, b, sort.column, locale);
  });
}
