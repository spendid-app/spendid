import { createRouter, createWebHistory, type Router, type RouteRecordRaw, type RouterHistory } from "vue-router";
import HomePage from "../pages/HomePage.vue";
import SignInPage from "../pages/SignInPage.vue";

export const ROUTE_NAMES = {
  home: "home",
  signIn: "signIn",
} as const;

/** Query parameter of the sign-in page that holds the path to return to once signed in. */
export const REDIRECT_QUERY = "redirect";

const routes: RouteRecordRaw[] = [
  { path: "/", name: ROUTE_NAMES.home, component: HomePage },
  { path: "/sign-in", name: ROUTE_NAMES.signIn, component: SignInPage },
];

/**
 * Creates the router of the application.
 *
 * @param history - The HTML5 history by default; tests pass a memory history.
 */
export function createAppRouter(history: RouterHistory = createWebHistory(import.meta.env.BASE_URL)): Router {
  return createRouter({ history, routes });
}
