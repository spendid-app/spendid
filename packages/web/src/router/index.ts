import { createRouter, createWebHistory, type Router, type RouteRecordRaw, type RouterHistory } from "vue-router";
import AppShell from "../layouts/AppShell.vue";
import GroupLayout from "../layouts/GroupLayout.vue";
import AccountPage from "../pages/AccountPage.vue";
import ConfirmEmailPage from "../pages/ConfirmEmailPage.vue";
import ForgotPasswordPage from "../pages/ForgotPasswordPage.vue";
import GroupSectionPage from "../pages/GroupSectionPage.vue";
import HomePage from "../pages/HomePage.vue";
import JoinPage from "../pages/JoinPage.vue";
import NotFoundPage from "../pages/NotFoundPage.vue";
import ResetPasswordPage from "../pages/ResetPasswordPage.vue";
import SignInPage from "../pages/SignInPage.vue";
import SignUpPage from "../pages/SignUpPage.vue";
import { applyScroll, rememberScroll, scrollOf } from "./scroll";
import { GROUP_SECTION_ROUTES, GROUP_SECTIONS, JOIN_PATH, JOIN_ROUTE_PATH, ROUTE_NAMES } from "./names";

/** Page of a route that always shows as a modal, over another page. */
const NoPage = { render: (): null => null };

const groupSectionRoutes: RouteRecordRaw[] = GROUP_SECTIONS.map((section): RouteRecordRaw => ({
  path: section,
  name: GROUP_SECTION_ROUTES[section],
  component: GroupSectionPage,
  meta: { groupSection: section },
}));

const routes: RouteRecordRaw[] = [
  { path: "/sign-in", name: ROUTE_NAMES.signIn, component: SignInPage, meta: { titleKey: "auth.signInTitle" } },
  { path: "/sign-up", name: ROUTE_NAMES.signUp, component: SignUpPage, meta: { titleKey: "auth.signUpTitle" } },
  {
    path: "/forgot-password",
    name: ROUTE_NAMES.forgotPassword,
    component: ForgotPasswordPage,
    meta: { titleKey: "auth.forgotPasswordTitle" },
  },
  {
    path: "/reset-password",
    name: ROUTE_NAMES.resetPassword,
    component: ResetPasswordPage,
    meta: { titleKey: "auth.resetPasswordTitle" },
  },
  {
    path: "/confirm-email",
    name: ROUTE_NAMES.confirmEmail,
    component: ConfirmEmailPage,
    meta: { titleKey: "auth.confirmEmailTitle" },
  },
  {
    path: "/",
    component: AppShell,
    children: [
      { path: "", name: ROUTE_NAMES.home, component: HomePage, meta: { titleKey: "home.title" } },
      { path: "account", name: ROUTE_NAMES.account, component: AccountPage, meta: { titleKey: "account.title" } },
      { path: JOIN_PATH, name: ROUTE_NAMES.joinWithLink, component: NoPage, meta: { titleKey: "joinLink.title" } },
      { path: JOIN_ROUTE_PATH, name: ROUTE_NAMES.join, component: JoinPage, props: true },
      { path: "groups/new", name: ROUTE_NAMES.createGroup, component: NoPage, meta: { titleKey: "groupForm.title" } },
      {
        path: "groups/:groupId",
        component: GroupLayout,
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
  { path: "/:path(.*)*", name: ROUTE_NAMES.notFound, component: NotFoundPage, meta: { titleKey: "notFound.title" } },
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

  return router;
}
