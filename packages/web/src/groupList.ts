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
 * Amounts of different currencies are never added together. *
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

/**
 * Keeps the groups whose title contains the search, whatever its case and accents.
 *
 * @param groups - Groups to filter.
 * @param search - Text typed by the user; a blank search keeps every group.
 * @param locale - Locale of the display, for the case of its letters.
 */
export function filterByTitle<T extends Pick<GroupListItem, "title">>(
  groups: readonly T[],
  search: string,
  locale: string,
): T[] {
  const needle = searchForm(search.trim(), locale);

  return groups.filter((group) => searchForm(group.title, locale).includes(needle));
}
