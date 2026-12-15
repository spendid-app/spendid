import { describe, expect, test } from "vitest";
import {
  countGroupsBy,
  filterGroups,
  nextSort,
  NO_FILTERS,
  panelFilterCount,
  sortableColumns,
  sortGroups,
  totalsByCurrency,
  type GroupFilters,
} from "../groupList";
import { ITALY, listItem } from "./support/shell";

function group(title: string, currencyCode: string, balanceMinor: string): ReturnType<typeof listItem> {
  return listItem({ ...ITALY, id: title, title, currencyCode }, balanceMinor);
}

/** A latest activity of a group, with the one field the order reads. */
function activityAt(at: string): NonNullable<ReturnType<typeof group>["summary"]["latestActivity"]> {
  return {
    seq: 1,
    entity: "expense",
    entityId: "01900000-0000-7000-8000-000000000101",
    op: "upsert",
    actor: null,
    participants: [],
    summary: { type: "expense" },
    at,
  };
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

describe("countGroupsBy", () => {
  const groups = [group("Italy trip", "EUR", "8640"), group("Flatshare", "EUR", "-1250"), group("Ski", "CHF", "0")];

  test("counts the groups of each currency, balance and role", () => {
    const counts = countGroupsBy(groups, NO_FILTERS, "en-US");

    expect([...counts.currencies]).toEqual([
      ["EUR", 2],
      ["CHF", 1],
    ]);
    expect(counts.balances).toEqual({ all: 3, owed: 1, owe: 1, settled: 1 });
    expect([...counts.roles]).toEqual([[ITALY.role, 3]]);
  });

  test("counts what the other filters keep, and leaves the filter of the same kind out", () => {
    const counts = countGroupsBy(groups, { ...NO_FILTERS, currencies: ["EUR"], balance: "settled" }, "en-US");

    expect([...counts.currencies]).toEqual([["CHF", 1]]);
    expect(counts.balances).toEqual({ all: 2, owed: 1, owe: 1, settled: 0 });
    expect([...counts.roles]).toEqual([]);
  });
});

describe("panelFilterCount", () => {
  test("counts the filters of the panel and leaves the search out", () => {
    expect(panelFilterCount({ ...NO_FILTERS, search: "ski" })).toBe(0);
    expect(panelFilterCount({ search: "", currencies: ["EUR"], balance: "owe", role: "all" })).toBe(2);
  });
});

function sortedTitles(sorted: readonly ReturnType<typeof group>[]): string[] {
  return sorted.map((item) => item.title);
}

describe("sorting", () => {
  const groups = [group("Italy trip", "EUR", "8640"), group("flatshare", "EUR", "-1250"), group("Ski", "EUR", "0")];

  test("orders by title without regard to the case, and by balance as numbers", () => {
    expect(sortedTitles(sortGroups(groups, { column: "title", direction: "asc" }, "en-US"))).toEqual([
      "flatshare",
      "Italy trip",
      "Ski",
    ]);
    expect(sortedTitles(sortGroups(groups, { column: "balance", direction: "desc" }, "en-US"))).toEqual([
      "Italy trip",
      "Ski",
      "flatshare",
    ]);
  });

  test("puts the groups without activity last in both directions", () => {
    const base = group("Italy trip", "EUR", "8640");
    const active = { ...base, summary: { ...base.summary, latestActivity: activityAt("2026-12-02T10:00:00.000Z") } };
    const mixed = [group("flatshare", "EUR", "-1250"), active];

    expect(sortedTitles(sortGroups(mixed, { column: "lastActivity", direction: "asc" }, "en-US"))).toEqual([
      "Italy trip",
      "flatshare",
    ]);
    expect(sortedTitles(sortGroups(mixed, { column: "lastActivity", direction: "desc" }, "en-US"))).toEqual([
      "Italy trip",
      "flatshare",
    ]);
  });

  test("keeps the order given without a sort", () => {
    expect(sortedTitles(sortGroups(groups, undefined, "en-US"))).toEqual(["Italy trip", "flatshare", "Ski"]);
  });

  test("sorts the amounts only within one currency", () => {
    expect(sortableColumns(groups)).toContain("balance");
    expect(sortableColumns([...groups, group("New York", "USD", "-4500")])).toEqual([
      "title",
      "participants",
      "lastActivity",
    ]);
  });

  test("goes from ascending to descending and then to no sort", () => {
    const ascending = nextSort(undefined, "title");

    expect(ascending).toEqual({ column: "title", direction: "asc" });
    expect(nextSort(ascending, "title")).toEqual({ column: "title", direction: "desc" });
    expect(nextSort({ column: "title", direction: "desc" }, "title")).toBeUndefined();
    expect(nextSort(ascending, "balance")).toEqual({ column: "balance", direction: "asc" });
  });
});
