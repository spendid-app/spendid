import type { RouteLocationResolvedGeneric } from "vue-router";
import {
  duplicatedExpenseOf,
  settlementPrefillOf,
  PANEL_QUERY,
  PARTICIPANTS_PANEL,
  ROUTE_NAMES,
  type GroupSection,
} from "./names";

/** The parts of a route, current or only resolved, that decide what a group shows. */
type ScreenRoute = Pick<RouteLocationResolvedGeneric, "name" | "meta" | "query">;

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
  /** The section of the page, which stays under the participants. */
  section: GroupSection;
  /** The route asks for the participants, which an expense can show over. */
  participantsAsked: boolean;
}

/** A section of the group. */
interface SectionScreen extends GroupScreenBase {
  kind: "section";
}

/** The participants and the invitation, over a section. */
interface ParticipantsScreen extends GroupScreenBase {
  kind: "participants";
}

/** An expense, in one of its screens. */
interface ExpenseScreen extends GroupScreenBase {
  kind: "expense";
  mode: ExpenseScreenMode;
}

/** What a group shows for a route. */
export type GroupScreen = SectionScreen | ParticipantsScreen | ExpenseScreen;

/** Reads what a group shows from a route. An expense comes before the participants, and those before the section. */
export function groupScreenOf(route: ScreenRoute): GroupScreen {
  const base: GroupScreenBase = {
    section: route.meta.groupSection ?? "expenses",
    participantsAsked: route.query[PANEL_QUERY] === PARTICIPANTS_PANEL,
  };

  const mode = EXPENSE_MODES.get(route.name);

  if (mode !== undefined) {
    return { ...base, kind: "expense", mode };
  }

  return { ...base, kind: base.participantsAsked ? "participants" : "section" };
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
    settled === undefined ? undefined : `settle=${settled.from}:${settled.to}:${settled.amountMinor}`,
  ].filter((part) => part !== undefined);

  return parts.length === 0 ? route.path : `${route.path}?${parts.join("&")}`;
}

/** Whether a route opens an expense, its detail or its form, which shows as a modal over a page of the group. */
export function opensExpense(route: Pick<RouteLocationResolvedGeneric, "name">): boolean {
  return EXPENSE_MODES.has(route.name);
}
