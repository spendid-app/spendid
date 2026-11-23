import { createRouter, createWebHistory, type Router, type RouteRecordRaw } from "vue-router";
import HomePage from "../pages/HomePage.vue";

/** Names of the routes, used instead of paths when navigating. */
const ROUTE_NAMES = {
  home: "home",
} as const;

const routes: RouteRecordRaw[] = [
  {
    path: "/",
    name: ROUTE_NAMES.home,
    component: HomePage,
  },
];

/**
 * Creates the router of the application, with the HTML5 history.
 *
 * @returns The vue-router instance.
 */
export function createAppRouter(): Router {
  return createRouter({
    history: createWebHistory(import.meta.env.BASE_URL),
    routes,
  });
}
