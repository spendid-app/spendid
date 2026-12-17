import { describe, expect, test } from "vitest";
import { calendarDateOf, formatCalendarDate, formatDayHeading } from "../dates";
import { rowsByDay } from "../expenseList";
import { groupBalancesOf } from "../groupBalances";
import { ANA, BEN, CHLOE, expenseOf, reimbursementOf, tripIn } from "./support/expenses";

describe("rowsByDay", () => {
  test("puts one heading before the expenses of each day, and keeps their order", () => {
    const [first, second, third] = [
      expenseOf(3, { date: "2026-12-05" }),
      expenseOf(2, { date: "2026-12-05" }),
      expenseOf(1, { date: "2026-11-30" }),
    ];

    expect(rowsByDay([first, second, third])).toEqual([
      { kind: "day", date: "2026-12-05", spentMinor: "18000" },
      { kind: "expense", expense: first },
      { kind: "expense", expense: second },
      { kind: "day", date: "2026-11-30", spentMinor: "9000" },
      { kind: "expense", expense: third },
    ]);
  });

  test("adds what each day spent, without the reimbursements, exactly beyond what a number holds", () => {
    const largest = 1_000_000_000_000;
    const expenses = [
      ...Array.from({ length: 10_000 }, (_, index) => expenseOf(index, { amountMinor: largest })),
      expenseOf(10_000, { amountMinor: 1 }),
      reimbursementOf(10_001, 3000),
      reimbursementOf(10_002, 2000),
    ];
    const days = rowsByDay(expenses).filter((row) => row.kind === "day");

    expect(days).toEqual([{ kind: "day", date: "2026-12-03", spentMinor: "10000000000000001" }]);
  });

  test("gives a day of reimbursements alone nothing spent", () => {
    expect(rowsByDay([reimbursementOf(1, 3000)])[0]).toEqual({ kind: "day", date: "2026-12-03", spentMinor: "0" });
  });

  test("gives no heading without expenses", () => {
    expect(rowsByDay([])).toEqual([]);
  });
});

describe("groupBalancesOf", () => {
  const group = tripIn("EUR");

  test("gives what each participant paid minus what they owe, and the transfers that settle it", () => {
    const { balances, transfers } = groupBalancesOf({
      group,
      participants: [CHLOE, BEN, ANA],
      expenses: [expenseOf(1), reimbursementOf(2, 1000)],
    });

    expect(balances).toEqual([
      { participantId: ANA.id, amount: 5000n },
      { participantId: BEN.id, amount: -2000n },
      { participantId: CHLOE.id, amount: -3000n },
    ]);
    expect(transfers).toEqual([
      { from: CHLOE.id, to: ANA.id, amount: 3000n },
      { from: BEN.id, to: ANA.id, amount: 2000n },
    ]);
  });

  test("keeps an archived participant only while they are not settled", () => {
    const participants = [ANA, { ...BEN, archived: true }, { ...CHLOE, archived: true }];
    const shares = [{ participantId: BEN.id, shareMinor: 9000 }];
    const { balances } = groupBalancesOf({ group, participants, expenses: [expenseOf(1, { shares })] });

    expect(balances.map(({ participantId }) => participantId)).toEqual([ANA.id, BEN.id]);
  });
});

describe("dates", () => {
  test("names a day with its year only when it is not the current one", () => {
    expect(formatDayHeading("2026-12-03", "2026-12-17", "en-US")).toBe("Thursday, December 3");
    expect(formatDayHeading("2025-12-03", "2026-12-17", "en-US")).toBe("Wednesday, December 3, 2025");
  });

  test("keeps the day of a calendar date", () => {
    expect(formatCalendarDate("2026-12-03", "en-US")).toBe("Dec 3, 2026");
  });

  test("reads the calendar date of an instant in the time zone of the user", () => {
    expect(calendarDateOf(new Date(2026, 0, 5, 23, 59))).toBe("2026-01-05");
    expect(calendarDateOf(new Date(2026, 10, 25, 0, 0))).toBe("2026-11-25");
  });
});
