import { describe, expect, test } from "vitest";
import { NO_FILTERS } from "../../components/home/groupList";
import { overviewQueryOf, readOverviewState, type OverviewState } from "../../components/home/overviewQuery";

const UNSET: OverviewState = { filters: NO_FILTERS, sorting: [] };

describe("readOverviewState", () => {
  test("reads the search, the filters and the sorting", () => {
    const query = { q: "ski", currency: "EUR,CHF", balance: "owe", role: "member", sort: "balance:desc" };

    expect(readOverviewState(query)).toEqual({
      filters: { search: "ski", currencies: ["EUR", "CHF"], balance: "owe", role: "member" },
      sorting: [{ id: "balance", desc: true }],
    });
  });

  test("gives no filter and no sorting for an empty query", () => {
    expect(readOverviewState({})).toEqual(UNSET);
  });

  test.each([
    ["an unknown balance", { balance: "banana" }],
    ["an unknown role", { role: "king" }],
    ["a currency that is not a code", { currency: "euros,," }],
    ["an unknown column", { sort: "color:asc" }],
    ["an unknown direction", { sort: "balance:sideways" }],
    ["a parameter without a value", { q: null, sort: null }],
  ])("ignores %s", (_case, query) => {
    expect(readOverviewState(query)).toEqual(UNSET);
  });

  test("keeps the first value of a parameter given several times", () => {
    expect(readOverviewState({ q: ["ski", "trip"] }).filters.search).toBe("ski");
  });
});

describe("overviewQueryOf", () => {
  test("writes nothing while nothing is filtered or sorted", () => {
    expect(overviewQueryOf({ filters: { ...NO_FILTERS, search: "   " }, sorting: [] })).toEqual({});
  });

  test("writes what differs from the defaults", () => {
    const state: OverviewState = {
      filters: { search: " ski ", currencies: ["EUR", "CHF"], balance: "owe", role: "member" },
      sorting: [{ id: "lastActivity", desc: false }],
    };

    expect(overviewQueryOf(state)).toEqual({
      q: "ski",
      currency: "EUR,CHF",
      balance: "owe",
      role: "member",
      sort: "lastActivity:asc",
    });
  });
});
