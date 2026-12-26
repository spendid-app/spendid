import {
  createRouter,
  createWebHistory,
  loadRouteLocation,
  type Router,
  type RouteRecordRaw,
  type RouterHistory,
} from "vue-router";
import { applyScroll, rememberScroll, scrollOf } from "./scroll";
import {
  GROUP_SECTION_ROUTES,
  GROUP_SECTIONS,
  JOIN_PATH,
  JOIN_ROUTE_PATH,
  MODAL_ROUTE_NAMES,
  ROUTE_NAMES,
} from "./names";
import { PAGES } from "./pages";

/** Page of a route that its layout draws itself: a section of a group, or a modal over another page. */
const NoPage = { render: (): null => null };

const groupSectionRoutes: RouteRecordRaw[] = GROUP_SECTIONS.map((section): RouteRecordRaw => ({
  path: section,
  name: GROUP_SECTION_ROUTES[section],
  component: NoPage,
  meta: { groupSection: section },
}));

const routes: RouteRecordRaw[] = [
  { path: "/sign-in", name: ROUTE_NAMES.signIn, component: PAGES.signIn, meta: { titleKey: "auth.signInTitle" } },
  { path: "/sign-up", name: ROUTE_NAMES.signUp, component: PAGES.signUp, meta: { titleKey: "auth.signUpTitle" } },
  {
    path: "/forgot-password",
    name: ROUTE_NAMES.forgotPassword,
    component: PAGES.forgotPassword,
    meta: { titleKey: "auth.forgotPasswordTitle" },
  },
  {
    path: "/reset-password",
    name: ROUTE_NAMES.resetPassword,
    component: PAGES.resetPassword,
    meta: { titleKey: "auth.resetPasswordTitle" },
  },
  {
    path: "/confirm-email",
    name: ROUTE_NAMES.confirmEmail,
    component: PAGES.confirmEmail,
    meta: { titleKey: "auth.confirmEmailTitle" },
  },
  {
    path: "/",
    component: PAGES.shell,
    children: [
      { path: "", name: ROUTE_NAMES.home, component: PAGES.home, meta: { titleKey: "home.title" } },
      { path: "account", name: ROUTE_NAMES.account, component: PAGES.account, meta: { titleKey: "account.title" } },
      { path: JOIN_PATH, name: ROUTE_NAMES.joinWithLink, component: NoPage, meta: { titleKey: "joinLink.title" } },
      { path: JOIN_ROUTE_PATH, name: ROUTE_NAMES.join, component: PAGES.join, props: true },
      { path: "groups/new", name: ROUTE_NAMES.createGroup, component: NoPage, meta: { titleKey: "groupForm.title" } },
      {
        path: "groups/:groupId",
        component: PAGES.group,
        children: [
          { path: "", name: ROUTE_NAMES.group, redirect: { name: ROUTE_NAMES.groupExpenses } },
          ...groupSectionRoutes,
          {
            path: "expenses/new",
            name: ROUTE_NAMES.groupExpenseNew,
            component: NoPage,
            meta: { groupSection: "expenses" },
          },
          {
            path: "expenses/:expenseId",
            name: ROUTE_NAMES.groupExpense,
            component: NoPage,
            meta: { groupSection: "expenses" },
          },
          {
            path: "expenses/:expenseId/edit",
            name: ROUTE_NAMES.groupExpenseEdit,
            component: NoPage,
            meta: { groupSection: "expenses" },
          },
        ],
      },
    ],
  },
  /* Outside the shell, whose requests would send a visitor without a session to sign in. */
  { path: "/:path(.*)*", name: ROUTE_NAMES.notFound, component: PAGES.notFound, meta: { titleKey: "notFound.title" } },
];

/**
 * Creates the router of the application.
 *
 * @param history - The HTML5 history by default; tests pass a memory history.
 */
export function createAppRouter(history: RouterHistory = createWebHistory(import.meta.env.BASE_URL)): Router {
  const router = createRouter({
    history,
    routes,
    scrollBehavior(to, from, saved): false {
      applyScroll(scrollOf(to, from, saved));

      return false;
    },
  });
  router.beforeEach(() => {
    rememberScroll();
  });
  router.beforeResolve(async (to, from) => {
    /* From a page of the shell, a modal shows over that page. */
    const entersShell = to.matched[0] !== from.matched[0];

    /* The overview shows under a modal opened directly, and the router only loads the page of the route it opens. */
    if (entersShell && MODAL_ROUTE_NAMES.some((name) => name === to.name)) {
      await loadRouteLocation(router.resolve({ name: ROUTE_NAMES.home }));
    }
  });

  return router;
}
