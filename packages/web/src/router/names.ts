import type { RouteLocationRaw } from "vue-router";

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
  account: "account",
  createOrJoin: "createOrJoin",
  group: "group",
  groupExpenses: "groupExpenses",
  groupBalance: "groupBalance",
  groupStats: "groupStats",
  groupActivity: "groupActivity",
  groupSettings: "groupSettings",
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

/** Location of a section of a group. */
export function groupSectionLocation(groupId: string, section: GroupSection): RouteLocationRaw {
  return { name: GROUP_SECTION_ROUTES[section], params: { groupId } };
}
