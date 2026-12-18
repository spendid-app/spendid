import type { LocationQuery, RouteLocationRaw } from "vue-router";
import type { ExpenseType } from "../components/expenses/expenseForm";

/** Sections of a group, in the order of its tabs. */
export const GROUP_SECTIONS = ["expenses", "balance", "stats", "activity", "settings"] as const;

/** A section of a group, shown under its header. */
export type GroupSection = (typeof GROUP_SECTIONS)[number];

declare module "vue-router" {
  interface RouteMeta {
    /** The section of a group that the route shows. */
    groupSection?: GroupSection;
  }
}

export const ROUTE_NAMES = {
  home: "home",
  signIn: "signIn",
  signUp: "signUp",
  forgotPassword: "forgotPassword",
  resetPassword: "resetPassword",
  account: "account",
  createOrJoin: "createOrJoin",
  group: "group",
  groupExpenses: "groupExpenses",
  groupBalance: "groupBalance",
  groupStats: "groupStats",
  groupActivity: "groupActivity",
  groupSettings: "groupSettings",
  groupExpenseNew: "groupExpenseNew",
  groupExpense: "groupExpense",
  groupExpenseEdit: "groupExpenseEdit",
} as const;

export const GROUP_SECTION_ROUTES: Record<GroupSection, string> = {
  expenses: ROUTE_NAMES.groupExpenses,
  balance: ROUTE_NAMES.groupBalance,
  stats: ROUTE_NAMES.groupStats,
  activity: ROUTE_NAMES.groupActivity,
  settings: ROUTE_NAMES.groupSettings,
};

/** Query parameter of the sign-in page that holds the path to return to once signed in. */
export const REDIRECT_QUERY = "redirect";

/** Query parameter that names the right panel open over a group, so Back closes it and a link opens it. */
export const PANEL_QUERY = "panel";

/** Value of the panel query parameter that opens the participants and the invitation. */
export const PARTICIPANTS_PANEL = "participants";

/** Tabs of the group panel of a large window, which shows the expenses beside it. */
export const GROUP_PANEL_TABS = ["balance", "stats", "activity", "participants", "settings"] as const;

/** A tab of the group panel. */
export type GroupPanelTab = (typeof GROUP_PANEL_TABS)[number];

/** Location of a tab of the group panel: a section, or the participants over the expenses. */
export function groupPanelLocation(groupId: string, tab: GroupPanelTab): RouteLocationRaw {
  return tab === "participants"
    ? { name: ROUTE_NAMES.groupExpenses, params: { groupId }, query: { [PANEL_QUERY]: PARTICIPANTS_PANEL } }
    : groupSectionLocation(groupId, tab);
}

/** Location of a section of a group. */
export function groupSectionLocation(groupId: string, section: GroupSection): RouteLocationRaw {
  return { name: GROUP_SECTION_ROUTES[section], params: { groupId } };
}

/** Location of the detail of an expense. */
export function expenseLocation(groupId: string, expenseId: string): RouteLocationRaw {
  return { name: ROUTE_NAMES.groupExpense, params: { groupId, expenseId } };
}

/** Location of the form that edits an expense. */
export function expenseEditLocation(groupId: string, expenseId: string): RouteLocationRaw {
  return { name: ROUTE_NAMES.groupExpenseEdit, params: { groupId, expenseId } };
}

/** Query parameter of the form of a new expense that names the expense it starts from. */
const DUPLICATE_QUERY = "duplicate";

/** Location of the form of a new expense that starts from a copy of another one. */
export function expenseDuplicateLocation(groupId: string, expenseId: string): RouteLocationRaw {
  return { name: ROUTE_NAMES.groupExpenseNew, params: { groupId }, query: { [DUPLICATE_QUERY]: expenseId } };
}

/** The expense that the form of a new expense copies, `undefined` when it starts empty. */
export function duplicatedExpenseOf(query: LocationQuery): string | undefined {
  const expenseId = query[DUPLICATE_QUERY];

  return typeof expenseId === "string" ? expenseId : undefined;
}

/** Query parameter of the form of a new expense that asks for a reimbursement rather than an expense. */
const TYPE_QUERY = "type";

/** Location of the form of a new expense, or of a new reimbursement. */
export function newExpenseLocation(groupId: string, type: ExpenseType = "expense"): RouteLocationRaw {
  return {
    name: ROUTE_NAMES.groupExpenseNew,
    params: { groupId },
    query: type === "expense" ? {} : { [TYPE_QUERY]: type },
  };
}

/** The kind of expense that the form of a new one starts with. */
export function newExpenseTypeOf(query: LocationQuery): ExpenseType {
  return query[TYPE_QUERY] === "reimbursement" ? "reimbursement" : "expense";
}

/** Query parameter of the reset page that holds the token of the link of the e-mail. */
export const RESET_TOKEN_QUERY = "token";

/** Query parameter of the reset page that the server sets instead of the token when the link is no longer valid. */
export const RESET_ERROR_QUERY = "error";
