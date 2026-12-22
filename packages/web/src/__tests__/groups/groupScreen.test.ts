import { describe, expect, it } from "vitest";
import { createMemoryHistory } from "vue-router";
import { createAppRouter } from "../../router";
import { groupScreenOf, type GroupScreen } from "../../router/groupScreen";

type ScreenCase = [path: string, screen: GroupScreen];

const CASES: ScreenCase[] = [
  ["/groups/g1/expenses", { kind: "section", section: "expenses" }],
  ["/groups/g1/balance", { kind: "section", section: "balance" }],
  ["/groups/g1/stats", { kind: "section", section: "stats" }],
  ["/groups/g1/activity", { kind: "section", section: "activity" }],
  ["/groups/g1/participants", { kind: "section", section: "participants" }],
  ["/groups/g1/settings", { kind: "section", section: "settings" }],
  ["/groups/g1/expenses/new", { kind: "expense", mode: "new", section: "expenses" }],
  ["/groups/g1/expenses/e1", { kind: "expense", mode: "detail", section: "expenses" }],
  ["/groups/g1/expenses/e1/edit", { kind: "expense", mode: "edit", section: "expenses" }],
];

describe("groupScreenOf", () => {
  const router = createAppRouter(createMemoryHistory());

  it.each(CASES)("reads what %s shows", (path, screen) => {
    expect(groupScreenOf(router.resolve(path))).toEqual(screen);
  });
});
