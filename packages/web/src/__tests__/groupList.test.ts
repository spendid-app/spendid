import { describe, expect, test } from "vitest";
import { filterByTitle, totalsByCurrency } from "../groupList";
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

describe("filterByTitle", () => {
  const groups = [group("Léa’s birthday", "EUR", "0"), group("Italy trip", "EUR", "0")];

  test("finds a title whatever its case and accents", () => {
    expect(filterByTitle(groups, "LEA", "en-US").map(({ title }) => title)).toEqual(["Léa’s birthday"]);
    expect(filterByTitle(groups, " trip ", "en-US").map(({ title }) => title)).toEqual(["Italy trip"]);
  });

  test("keeps every group for a blank search and none for an unknown title", () => {
    expect(filterByTitle(groups, "  ", "en-US")).toHaveLength(2);
    expect(filterByTitle(groups, "ski", "en-US")).toEqual([]);
  });
});
