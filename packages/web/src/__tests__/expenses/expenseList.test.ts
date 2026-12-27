import { describe, expect, test } from "vitest";
import { calendarDateOf, formatCalendarDate, formatPeriodHeading } from "../../lib/dates";
import { rowsByPeriod } from "../../domain/expenses/expenseList";
import { createPeriodFinder } from "../../domain/expenses/expensePeriods";
import { expenseOf, reimbursementOf } from "../support/expenses";

/** The periods of expenses of 90.00 at these dates, seen on a day, each with its number of expenses. */
function periodsAt(today: string, dates: readonly string[], locale = "fr-FR"): [string, string | null, number][] {
  const expenses = dates.map((date, index) => expenseOf(index, { date }));

  return rowsByPeriod(expenses, createPeriodFinder(today, locale)).flatMap((row) =>
    row.kind === "period" ? [[row.first, row.last, Number(row.spentMinor) / 9000]] : [],
  );
}

describe("rowsByPeriod", () => {
  /* A Sunday. Each pair of dates is on both sides of a limit. */
  const today = "2026-12-27";
  const dates = [
    ["2027-01-09", "2026-12-28"],
    ["2026-12-27"],
    ["2026-12-26"],
    ["2026-12-25"],
    ["2026-12-24", "2026-12-21"],
    ["2026-12-20", "2026-12-14"],
    ["2026-12-13", "2026-12-01"],
    ["2026-11-30", "2026-11-01"],
    ["2026-01-31", "2026-01-01"],
    ["2025-12-31", "2025-01-01"],
    ["2024-12-31"],
  ].flat();
  const periods = [
    ["2026-12-28", null, 2],
    ["2026-12-27", "2026-12-27", 1],
    ["2026-12-26", "2026-12-26", 1],
    ["2026-12-25", "2026-12-25", 1],
    ["2026-12-21", "2026-12-24", 2],
    ["2026-12-14", "2026-12-20", 2],
    ["2026-12-01", "2026-12-13", 2],
    ["2026-11-01", "2026-11-30", 2],
    ["2026-01-01", "2026-01-31", 2],
    ["2025-01-01", "2025-12-31", 2],
    ["2024-01-01", "2024-12-31", 1],
  ];

  test("groups by day, week, month then year, whichever way the dates go", () => {
    expect(periodsAt(today, dates)).toEqual(periods);
    expect(periodsAt(today, dates.toReversed())).toEqual(periods.toReversed());
  });

  test("keeps a week whole over a change of year, and starts the older months and years before it", () => {
    expect(periodsAt("2027-01-05", ["2027-01-02", "2026-12-28", "2026-12-27", "2026-02-01", "2026-01-31"])).toEqual([
      ["2026-12-28", "2027-01-02", 2],
      ["2026-12-01", "2026-12-27", 1],
      ["2026-02-01", "2026-02-28", 1],
      ["2026-01-01", "2026-01-31", 1],
    ]);
  });

  test("starts the weeks on the day of the locale", () => {
    expect(periodsAt("2026-12-23", ["2026-12-20", "2026-12-19"], "en-US")).toEqual([
      ["2026-12-20", "2026-12-20", 1],
      ["2026-12-13", "2026-12-19", 1],
    ]);
  });

  test("adds what a period spent, without the reimbursements, exactly beyond what a number holds", () => {
    const largest = 1_000_000_000_000;
    const expenses = [
      ...Array.from({ length: 10_000 }, (_, index) => expenseOf(index, { amountMinor: largest })),
      expenseOf(10_000, { amountMinor: 1 }),
      reimbursementOf(10_001, 3000),
    ];
    const rows = rowsByPeriod(expenses, createPeriodFinder("2026-12-27", "en-US"));

    expect(rows[0]).toMatchObject({ kind: "period", spentMinor: "10000000000000001" });
    expect(rows).toHaveLength(expenses.length + 1);
  });
});

describe("dates", () => {
  test.each([
    ["2026-12-03", "2026-12-03", "Thursday, December 3"],
    ["2025-12-03", "2025-12-03", "Wednesday, December 3, 2025"],
    ["2026-12-01", "2026-12-13", "December 1 – 13"],
    ["2025-12-29", "2026-01-04", "December 29, 2025 – January 4, 2026"],
    ["2026-11-01", "2026-11-30", "November"],
    ["2025-11-01", "2025-11-30", "November 2025"],
    ["2025-01-01", "2025-03-31", "January – March 2025"],
    ["2025-01-01", "2025-12-31", "2025"],
  ])(
    "names the days from %s to %s by what they cover, with a year that is not the current one",
    (first, last, name) => {
      /* The spaces around the dash of a range are not the same in every version of the locale data. */
      expect(formatPeriodHeading(first, last, "2026-12-17", "en-US").replace(/\s*–\s*/gu, " – ")).toBe(name);
    },
  );

  test("keeps the day of a calendar date", () => {
    expect(formatCalendarDate("2026-12-03", "en-US")).toBe("Dec 3, 2026");
  });

  test("reads the calendar date of an instant in the time zone of the user", () => {
    expect(calendarDateOf(new Date(2026, 0, 5, 23, 59))).toBe("2026-01-05");
    expect(calendarDateOf(new Date(2026, 10, 25, 0, 0))).toBe("2026-11-25");
  });
});
