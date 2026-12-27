import type { ExpenseType } from "@spendid/shared";
import type { LocationQuery, LocationQueryRaw, RouteLocationNormalizedLoaded, RouteLocationRaw } from "vue-router";

/** Sections of a group, in the order of its tabs. */
export const GROUP_SECTIONS = ["expenses", "balance", "stats", "activity", "participants", "settings"] as const;

/** A section of a group, shown under its header. */
export type GroupSection = (typeof GROUP_SECTIONS)[number];

/** Sections that a phone shows as tabs under the header; the others are in the menu of the header. */
export const PHONE_TAB_SECTIONS: readonly GroupSection[] = ["expenses", "balance"];

declare module "vue-router" {
  interface RouteMeta {
    /** The section of a group that the route shows. */
    groupSection?: GroupSection;
    /** Message key of the title of the page; without one, what the page shows names it (`usePageTitle`). */
    titleKey?: string;
  }
}

export const ROUTE_NAMES = {
  home: "home",
  signIn: "signIn",
  signUp: "signUp",
  forgotPassword: "forgotPassword",
  resetPassword: "resetPassword",
  confirmEmail: "confirmEmail",
  join: "join",
  joinWithLink: "joinWithLink",
  account: "account",
  createGroup: "createGroup",
  group: "group",
  groupExpenses: "groupExpenses",
  groupBalance: "groupBalance",
  groupStats: "groupStats",
  groupActivity: "groupActivity",
  groupParticipants: "groupParticipants",
  groupSettings: "groupSettings",
  groupExpenseNew: "groupExpenseNew",
  groupExpense: "groupExpense",
  groupExpenseEdit: "groupExpenseEdit",
  notFound: "notFound",
} as const;

/** Routes that show as a modal over another page, at some widths of the window at least. */
export const MODAL_ROUTE_NAMES = [ROUTE_NAMES.account, ROUTE_NAMES.createGroup, ROUTE_NAMES.joinWithLink] as const;

export const GROUP_SECTION_ROUTES: Record<GroupSection, string> = {
  expenses: ROUTE_NAMES.groupExpenses,
  balance: ROUTE_NAMES.groupBalance,
  stats: ROUTE_NAMES.groupStats,
  activity: ROUTE_NAMES.groupActivity,
  participants: ROUTE_NAMES.groupParticipants,
  settings: ROUTE_NAMES.groupSettings,
};

/** Query parameter of the sign-in page that holds the path to return to once signed in. */
export const REDIRECT_QUERY = "redirect";

/** Query parameter of the sign-in page that tells that the deletion of the account was just requested. */
export const ACCOUNT_DELETION_QUERY = "deletion-requested";

/**
 * Query parameter that names the dialog open over a group, so Back closes it and a link opens it.
 */
export const DIALOG_QUERY = "dialog";

/** Value of the dialog query parameter that opens the invitation: its link and its QR code. */
export const INVITE_DIALOG = "invite";

/** Location of the invitation dialog over a page of a group. */
export function inviteLocation({ path, query, hash }: RouteLocationNormalizedLoaded): RouteLocationRaw {
  return { path, query: { ...query, [DIALOG_QUERY]: INVITE_DIALOG }, hash };
}

/** Path of the pages that join a group: the dialog that reads an invitation link, then the page of its token. */
export const JOIN_PATH = "/join";

/** Pattern of the route that an invitation link opens. */
export const JOIN_ROUTE_PATH = `${JOIN_PATH}/:token`;

/** Path of the invitation link of a group, which opens the page to join it. */
export function invitationPath(token: string): string {
  return `${JOIN_PATH}/${encodeURIComponent(token)}`;
}

/** Tabs of the group panel of a large window, which shows the expenses beside it. */
export const GROUP_PANEL_TABS = ["balance", "stats", "activity", "participants", "settings"] as const;

/** A tab of the group panel. */
export type GroupPanelTab = (typeof GROUP_PANEL_TABS)[number];

/** Tabs of the account settings, in their order. */
export const ACCOUNT_TABS = ["profile", "preferences", "shortcuts", "account", "about"] as const;

/** A tab of the account settings. */
export type AccountTab = (typeof ACCOUNT_TABS)[number];

/** Query parameter of the account settings that names their open tab; the first one opens without it. */
const ACCOUNT_TAB_QUERY = "tab";

/** The tab of the account settings that a query opens, the first one when it names none. */
export function accountTabOf(query: LocationQuery): AccountTab {
  return ACCOUNT_TABS.find((tab) => tab === query[ACCOUNT_TAB_QUERY]) ?? ACCOUNT_TABS[0];
}

/** The query of the account settings that opens a tab. */
export function accountTabQuery(tab: AccountTab): LocationQuery {
  return tab === ACCOUNT_TABS[0] ? {} : { [ACCOUNT_TAB_QUERY]: tab };
}

/**
 * Location of a section of a group.
 *
 * @param kept - Query to keep from one section to another, such as the filters of the expenses.
 */
export function groupSectionLocation(
  groupId: string,
  section: GroupSection,
  kept: LocationQueryRaw = {},
): RouteLocationRaw {
  return { name: GROUP_SECTION_ROUTES[section], params: { groupId }, query: kept };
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

/**
 * Query parameters of the form of a new reimbursement that settles a transfer: who pays and who receives.
 *
 * The amount is not one of them: the form reads it from the settlement plan as it stands, which sync may change.
 */
const SETTLEMENT_QUERY = { from: "from", to: "to" } as const;

/** A transfer of the settlement plan, which the form of a new reimbursement starts from. */
export interface SettlementPrefill {
  readonly from: string;
  readonly to: string;
}

/** Location of the form of a new reimbursement filled with a transfer of the settlement plan. */
export function settlementLocation(groupId: string, prefill: SettlementPrefill): RouteLocationRaw {
  return {
    name: ROUTE_NAMES.groupExpenseNew,
    params: { groupId },
    query: {
      [TYPE_QUERY]: "reimbursement",
      [SETTLEMENT_QUERY.from]: prefill.from,
      [SETTLEMENT_QUERY.to]: prefill.to,
    },
  };
}

/** The transfer that the form of a new reimbursement starts from, `undefined` when it starts empty. */
export function settlementPrefillOf(query: LocationQuery): SettlementPrefill | undefined {
  const from = query[SETTLEMENT_QUERY.from];
  const to = query[SETTLEMENT_QUERY.to];

  if (typeof from !== "string" || typeof to !== "string") {
    return undefined;
  }

  return { from, to };
}

/** Query parameter of the reset page that holds the token of the link of the e-mail. */
export const RESET_TOKEN_QUERY = "token";

/** Query parameter that the server adds to the page of the link of an e-mail when the link is no longer valid. */
export const LINK_ERROR_QUERY = "error";
