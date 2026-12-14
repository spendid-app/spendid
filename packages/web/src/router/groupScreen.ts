import type { RouteLocationResolvedGeneric } from "vue-router";
import { PANEL_QUERY, PARTICIPANTS_PANEL, ROUTE_NAMES, type GroupSection } from "./names";

/** The parts of a route, current or only resolved, that decide what a group shows. */
type ScreenRoute = Pick<RouteLocationResolvedGeneric, "name" | "meta" | "query">;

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

/** An expense: a new one, or the detail of one. */
interface ExpenseScreen extends GroupScreenBase {
  kind: "expense";
  isNew: boolean;
}

/** What a group shows for a route. */
export type GroupScreen = SectionScreen | ParticipantsScreen | ExpenseScreen;

/** Reads what a group shows from a route. An expense comes before the participants, and those before the section. */
export function groupScreenOf(route: ScreenRoute): GroupScreen {
  const base: GroupScreenBase = {
    section: route.meta.groupSection ?? "expenses",
    participantsAsked: route.query[PANEL_QUERY] === PARTICIPANTS_PANEL,
  };

  if (route.name === ROUTE_NAMES.groupExpense || route.name === ROUTE_NAMES.groupExpenseNew) {
    return { ...base, kind: "expense", isNew: route.name === ROUTE_NAMES.groupExpenseNew };
  }

  return { ...base, kind: base.participantsAsked ? "participants" : "section" };
}
