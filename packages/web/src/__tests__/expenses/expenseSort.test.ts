import type { Category, Expense } from "@spendid/client";
import { describe, expect, test } from "vitest";
import { nextExpenseSort, sortExpenses, type ExpenseSort } from "../../domain/expenses/expenseSort";
import { ANA, BEN, CHLOE, expenseOf, reimbursementOf, RESTAURANT } from "../support/expenses";

const TRANSPORT: Category = { ...RESTAURANT, id: "01900000-0000-7000-8000-cccc00000002", name: "Transport" };

const paidBack = { ...reimbursementOf(1, 3000), title: "Cash", date: "2026-04-30" };
const tram = expenseOf(2, {
  title: "tram 10",
  amountMinor: 1000,
  date: "2026-03-10",
  categoryId: TRANSPORT.id,
  payers: [{ participantId: CHLOE.id, amountMinor: 1000 }],
});
const eclairs = expenseOf(3, {
  title: "Éclairs",
  amountMinor: 900,
  date: "2026-03-10",
  payers: [{ participantId: ANA.id, amountMinor: 900 }],
});
const oldTram = expenseOf(4, {
  title: "Tram 9",
  amountMinor: 10_000,
  date: "2026-02-01",
  categoryId: null,
  payers: [{ participantId: ANA.id, amountMinor: 10_000 }],
});
const EXPENSES = [paidBack, tram, eclairs, oldTram];

function sorted(id: ExpenseSort["id"], desc = false): Expense[] {
  return sortExpenses(
    EXPENSES,
    { id, desc },
    { participants: [ANA, BEN, CHLOE], categories: [RESTAURANT, TRANSPORT], locale: "en-US" },
  );
}

describe("order of the expenses", () => {
  test.each<[ExpenseSort["id"], Expense[]]>([
    ["title", [paidBack, eclairs, oldTram, tram]],
    ["amount", [eclairs, tram, paidBack, oldTram]],
    ["payers", [eclairs, oldTram, paidBack, tram]],
    ["date", [oldTram, tram, eclairs, paidBack]],
  ])("follows the %s, and keeps the order of those it does not tell apart", (column, expected) => {
    expect(sorted(column)).toEqual(expected);
  });

  test("puts the expenses without a category then the reimbursements last, ascending as descending", () => {
    expect(sorted("category")).toEqual([eclairs, tram, oldTram, paidBack]);
    expect(sorted("category", true)).toEqual([tram, eclairs, oldTram, paidBack]);
  });
});

describe("click on the header of a column", () => {
  test("goes from ascending to descending, then back to the newest first", () => {
    const first = nextExpenseSort(undefined, "amount");
    const second = nextExpenseSort(first, "amount");

    expect(first).toEqual({ id: "amount", desc: false });
    expect(second).toEqual({ id: "amount", desc: true });
    expect(nextExpenseSort(second, "amount")).toBeUndefined();
  });

  test("turns the date around, or comes back to it from another column", () => {
    const oldestFirst = nextExpenseSort(undefined, "date");

    expect(oldestFirst).toEqual({ id: "date", desc: false });
    expect(nextExpenseSort(oldestFirst, "date")).toBeUndefined();
    expect(nextExpenseSort({ id: "title", desc: true }, "date")).toBeUndefined();
  });
});
