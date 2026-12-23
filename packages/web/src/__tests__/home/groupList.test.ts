import { describe, expect, test } from "vitest";
import {
  BALANCE_FILTERS,
  countGroupsBy,
  filterGroups,
  NO_FILTERS,
  panelFilterCount,
  sortableColumns,
  totalsByCurrency,
  type GroupFilters,
} from "../../components/home/groupList";
import { ITALY, listItem } from "../support/shell";

function group(title: string, currencyCode: string, balanceMinor: string | null): ReturnType<typeof listItem> {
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
      { currency: "EUR", owedMinor: "11640", oweMinor: "-1250", owedCount: 2, oweCount: 1 },
      { currency: "CHF", owedMinor: "0", oweMinor: "0", owedCount: 0, oweCount: 0 },
      { currency: "USD", owedMinor: "0", oweMinor: "-4500", owedCount: 0, oweCount: 1 },
    ]);
  });

  test("leaves out a group where I am no participant", () => {
    const groups = [group("Italy trip", "EUR", "8640"), group("Team", "EUR", null), group("Club", "CHF", null)];

    expect(totalsByCurrency(groups)).toEqual([
      { currency: "EUR", owedMinor: "8640", oweMinor: "0", owedCount: 1, oweCount: 0 },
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

  test("keeps a group where I am no participant only when any balance matches", () => {
    const team = [group("Team", "EUR", null)];
    const kept = BALANCE_FILTERS.filter(
      (balance) => filterGroups(team, { ...NO_FILTERS, balance }, "en-US").length > 0,
    );

    expect(kept).toEqual(["all"]);
    expect(countGroupsBy(team, NO_FILTERS, "en-US").balances).toEqual({ all: 1, owed: 0, owe: 0, settled: 0 });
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

describe("sortableColumns", () => {
  test("sorts the amounts only within one currency", () => {
    const euros = [group("Italy trip", "EUR", "8640"), group("Flatshare", "EUR", "-1250")];

    expect(sortableColumns(euros)).toContain("balance");
    expect(sortableColumns([...euros, group("New York", "USD", "-4500")])).toEqual([
      "title",
      "participants",
      "lastActivity",
    ]);
  });
});
