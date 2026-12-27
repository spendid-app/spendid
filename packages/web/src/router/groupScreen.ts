import type { RouteLocationResolvedGeneric } from "vue-router";
import type { Layout } from "../composables/shell/layout";
import { duplicatedExpenseOf, settlementPrefillOf, ROUTE_NAMES, type GroupSection } from "./names";

/** The parts of a route, current or only resolved, that decide what a group shows. */
type ScreenRoute = Pick<RouteLocationResolvedGeneric, "name" | "meta">;

/** What a group shows of an expense: the form of a new one, its detail, or the form that edits it. */
type ExpenseScreenMode = "new" | "detail" | "edit";

/** The screen of an expense that each route shows. */
const EXPENSE_MODES: ReadonlyMap<unknown, ExpenseScreenMode> = new Map([
  [ROUTE_NAMES.groupExpenseNew, "new"],
  [ROUTE_NAMES.groupExpense, "detail"],
  [ROUTE_NAMES.groupExpenseEdit, "edit"],
]);

/** What a route of a group holds, whatever it shows. */
interface GroupScreenBase {
  /** The section of the page, which stays under an expense. */
  section: GroupSection;
}

/** A section of the group. */
interface SectionScreen extends GroupScreenBase {
  kind: "section";
}

/** An expense, in one of its screens. */
interface ExpenseScreen extends GroupScreenBase {
  kind: "expense";
  mode: ExpenseScreenMode;
}

/** What a group shows for a route. */
export type GroupScreen = SectionScreen | ExpenseScreen;

/** Reads what a group shows from a route. An expense comes before the section. */
export function groupScreenOf(route: ScreenRoute): GroupScreen {
  const base: GroupScreenBase = { section: route.meta.groupSection ?? "expenses" };
  const mode = EXPENSE_MODES.get(route.name);

  return mode === undefined ? { ...base, kind: "section" } : { ...base, kind: "expense", mode };
}

/**
 * What tells apart two screens of an expense: its path, what a new one copies, and the transfer it settles.
 *
 * A screen is drawn anew when its key changes, so that the form of a new expense opened from a copy starts again.
 */
export function expenseScreenKey(route: Pick<RouteLocationResolvedGeneric, "path" | "query">): string {
  const duplicated = duplicatedExpenseOf(route.query);
  const settled = settlementPrefillOf(route.query);
  const parts = [
    duplicated === undefined ? undefined : `duplicate=${duplicated}`,
    settled === undefined ? undefined : `settle=${settled.from}:${settled.to}`,
  ].filter((part) => part !== undefined);

  return parts.length === 0 ? route.path : `${route.path}?${parts.join("&")}`;
}

/** Whether a route opens an expense, its detail or its form, which shows as a modal over a page of the group. */
export function opensExpense(route: Pick<RouteLocationResolvedGeneric, "name">): boolean {
  return EXPENSE_MODES.has(route.name);
}

/** Whether a page of a group lists its expenses: a large window always does, the others only on their own section. */
export function listsExpenses(
  route: ScreenRoute & Pick<RouteLocationResolvedGeneric, "params">,
  layout: Layout,
): boolean {
  if (route.params["groupId"] === undefined || opensExpense(route)) {
    return false;
  }

  return layout === "large" || groupScreenOf(route).section === "expenses";
}
