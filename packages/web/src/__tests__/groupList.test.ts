import { describe, expect, test } from "vitest";
import { filterGroups, NO_FILTERS, totalsByCurrency, type GroupFilters } from "../groupList";
import { ITALY, listItem } from "./support/shell";

function group(title: string, currencyCode: string, balanceMinor: string): ReturnType<typeof listItem> {
  return listItem({ ...ITALY, id: title, title, currencyCode }, balanceMinor);
}

describe("totalsByCurrency", () => {
  test("adds what I am owed and what I owe in each currency, never across currencies", () => {
    const groups = [
      group("Italy trip", "EUR", "8640"),
      group("Flatshare", "EUR", "-1250"),
      group("Ski", "CHF", "0"),
      group("Birthday", "EUR", "3000"),
      group("New York", "USD", "-4500"),
    ];

    expect(totalsByCurrency(groups)).toEqual([
      { currency: "EUR", owedMinor: "11640", oweMinor: "-1250" },
      { currency: "CHF", owedMinor: "0", oweMinor: "0" },
      { currency: "USD", owedMinor: "0", oweMinor: "-4500" },
    ]);
  });

  test("keeps every digit of sums beyond the safe integers", () => {
    const groups = [group("A", "EUR", "9007199254740993"), group("B", "EUR", "9007199254740993")];

    expect(totalsByCurrency(groups)[0]?.owedMinor).toBe("18014398509481986");
  });

  test("gives no total without groups", () => {
    expect(totalsByCurrency([])).toEqual([]);
  });
});

describe("filterGroups", () => {
  const groups = [
    group("Léa’s birthday", "EUR", "0"),
    group("Italy trip", "EUR", "8640"),
    { ...group("New York", "USD", "-4500"), role: "member" },
    group("Ski", "CHF", "-1250"),
  ];

  function titles(filters: Partial<GroupFilters>): string[] {
    return filterGroups(groups, { ...NO_FILTERS, ...filters }, "en-US").map(({ title }) => title);
  }

  test("finds a title whatever its case and accents", () => {
    expect(titles({ search: "LEA" })).toEqual(["Léa’s birthday"]);
    expect(titles({ search: " trip " })).toEqual(["Italy trip"]);
  });

  test("keeps every group without a filter, and none for an unknown title", () => {
    expect(titles({ search: "  " })).toHaveLength(4);
    expect(titles({ search: "tokyo" })).toEqual([]);
  });

  test("keeps the groups of a currency", () => {
    expect(titles({ currencies: ["EUR"] })).toEqual(["Léa’s birthday", "Italy trip"]);
    expect(titles({ currencies: ["USD", "CHF"] })).toEqual(["New York", "Ski"]);
  });

  test("keeps the groups where I am owed, where I owe or that are settled", () => {
    expect(titles({ balance: "owed" })).toEqual(["Italy trip"]);
    expect(titles({ balance: "owe" })).toEqual(["New York", "Ski"]);
    expect(titles({ balance: "settled" })).toEqual(["Léa’s birthday"]);
  });

  test("keeps the groups where I have a role", () => {
    expect(titles({ role: "member" })).toEqual(["New York"]);
  });

  test("combines the filters", () => {
    expect(titles({ balance: "owe", currencies: ["CHF"] })).toEqual(["Ski"]);
    expect(titles({ balance: "owe", currencies: ["EUR"] })).toEqual([]);
  });
});
