import { describe, expect, it } from "vitest";
import { createMemoryHistory } from "vue-router";
import { createAppRouter } from "../../router";
import { groupScreenOf, type GroupScreen } from "../../router/groupScreen";

type ScreenCase = [path: string, screen: GroupScreen];

const CASES: ScreenCase[] = [
  ["/groups/g1/expenses", { kind: "section", section: "expenses", participantsAsked: false }],
  ["/groups/g1/balance", { kind: "section", section: "balance", participantsAsked: false }],
  ["/groups/g1/stats", { kind: "section", section: "stats", participantsAsked: false }],
  ["/groups/g1/activity", { kind: "section", section: "activity", participantsAsked: false }],
  ["/groups/g1/settings", { kind: "section", section: "settings", participantsAsked: false }],
  ["/groups/g1/expenses?panel=other", { kind: "section", section: "expenses", participantsAsked: false }],
  ["/groups/g1/expenses?panel=participants", { kind: "participants", section: "expenses", participantsAsked: true }],
  ["/groups/g1/stats?panel=participants", { kind: "participants", section: "stats", participantsAsked: true }],
  ["/groups/g1/expenses/new", { kind: "expense", mode: "new", section: "expenses", participantsAsked: false }],
  ["/groups/g1/expenses/e1", { kind: "expense", mode: "detail", section: "expenses", participantsAsked: false }],
  ["/groups/g1/expenses/e1/edit", { kind: "expense", mode: "edit", section: "expenses", participantsAsked: false }],
  [
    "/groups/g1/expenses/e1?panel=participants",
    { kind: "expense", mode: "detail", section: "expenses", participantsAsked: true },
  ],
];

describe("groupScreenOf", () => {
  const router = createAppRouter(createMemoryHistory());

  it.each(CASES)("reads what %s shows", (path, screen) => {
    expect(groupScreenOf(router.resolve(path))).toEqual(screen);
  });
});
