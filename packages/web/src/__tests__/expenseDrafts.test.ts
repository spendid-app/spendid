import { afterEach, describe, expect, test } from "vitest";
import {
  readExpenseDraft,
  removeAllExpenseDrafts,
  removeExpenseDraft,
  saveExpenseDraft,
} from "../components/expenses/expenseDrafts";
import { newExpenseState } from "../components/expenses/expenseFormState";
import { EXPENSE_DRAFT_KEY_PREFIX } from "../config/expenses";
import { ANA, BEN, RESTAURANT, tripIn } from "./support/expenses";

const GROUP = tripIn("EUR");
const OTHER_GROUP_ID = "01900000-0000-7000-8000-dddd00000002";

const DRAFT = {
  ...newExpenseState(
    {
      group: GROUP,
      participants: [ANA, BEN],
      categories: [RESTAURANT],
      memberships: [],
      expenses: [],
      media: [],
      unsentCount: 0,
    },
    "2026-12-18",
  ),
  title: "Groceries",
};

afterEach(() => {
  localStorage.clear();
});

describe("drafts of the expense form", () => {
  test("keeps a draft for each group and each target", () => {
    saveExpenseDraft(GROUP.id, { kind: "new", type: "expense" }, DRAFT);

    expect(readExpenseDraft(GROUP.id, { kind: "new", type: "expense" })).toEqual(DRAFT);
    expect(readExpenseDraft(OTHER_GROUP_ID, { kind: "new", type: "expense" })).toBeUndefined();
    expect(readExpenseDraft(GROUP.id, { kind: "new", type: "reimbursement" })).toBeUndefined();
    expect(readExpenseDraft(GROUP.id, { kind: "edit", expenseId: DRAFT.entityId })).toBeUndefined();

    removeExpenseDraft(GROUP.id, { kind: "new", type: "expense" });

    expect(readExpenseDraft(GROUP.id, { kind: "new", type: "expense" })).toBeUndefined();
  });

  test.each([
    ["another version", JSON.stringify({ version: 0, state: DRAFT })],
    ["another shape", JSON.stringify({ version: 1, state: { title: "Groceries" } })],
    ["no JSON", "{"],
  ])("ignores a draft of %s", (_case, stored) => {
    localStorage.setItem(`${EXPENSE_DRAFT_KEY_PREFIX}:${GROUP.id}:new:expense`, stored);

    expect(readExpenseDraft(GROUP.id, { kind: "new", type: "expense" })).toBeUndefined();
  });

  test("forgets every draft, and nothing else, as the session ends", () => {
    saveExpenseDraft(GROUP.id, { kind: "new", type: "expense" }, DRAFT);
    saveExpenseDraft(OTHER_GROUP_ID, { kind: "duplicate", expenseId: DRAFT.entityId }, DRAFT);
    localStorage.setItem("spendid-sidebar", "{}");

    removeAllExpenseDrafts();

    expect(Object.keys(localStorage)).toEqual(["spendid-sidebar"]);
  });
});
