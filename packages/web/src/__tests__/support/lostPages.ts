import { http, HttpResponse } from "msw";
import type { SetupServer } from "msw/node";
import type { Router } from "vue-router";
import { PageLoadError } from "../../router/pages";
import { API_URL } from "./api";

/**
 * Makes the file of a route impossible to load, as when the network drops before the page was loaded.
 *
 * The server is found out of reach too, once the page asks it: the application says so, and is not loaded again.
 *
 * @param name - The name of the route, one of `ROUTE_NAMES`.
 */
export function losePage(server: SetupServer, router: Router, name: string): void {
  server.use(http.get(`${API_URL}/server`, () => HttpResponse.error()));
  /* A route takes the place of the one of the same name. */
  router.addRoute({
    name,
    path: router.getRoutes().find((route) => route.name === name)?.path ?? "",
    component: async () => await Promise.reject(new PageLoadError(new TypeError("Failed to fetch."))),
  });
}
