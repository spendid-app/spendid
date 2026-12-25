import type {
  LocationQuery,
  LocationQueryRaw,
  LocationQueryValue,
  RouteLocationNormalizedLoaded,
  Router,
} from "vue-router";
import { REDIRECT_QUERY, ROUTE_NAMES } from "./names";

/** Page that a sign-in opens when it was not sent from another one. */
const DEFAULT_TARGET = "/";

/**
 * The path to open once signed in, from the redirect query parameter of the sign-in page.
 *
 * Only a path of this application is followed: anything else, such as `//host` or a full URL that a crafted link
 * carries, opens the overview.
 */
export function redirectTarget(value: LocationQueryValue | LocationQueryValue[] | undefined): string {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) {
    return DEFAULT_TARGET;
  }

  return value;
}

/** The part of a query that names the page to return to once signed in, for a link to another page of the account. */
export function redirectQueryOf(query: LocationQuery): LocationQueryRaw {
  return { [REDIRECT_QUERY]: query[REDIRECT_QUERY] };
}

/**
 * The token of the invitation that a route opens, or returns to once signed in; `undefined` for any other route.
 *
 * @param router - The router, which reads the path to return to.
 * @param route - The page of the invitation, or a page of the account that it sent the user to.
 */
export function invitationTokenOf(
  router: Router,
  route: Pick<RouteLocationNormalizedLoaded, "name" | "params" | "query">,
): string | undefined {
  const target = route.name === ROUTE_NAMES.join ? route : router.resolve(redirectTarget(route.query[REDIRECT_QUERY]));
  const token = target.params["token"];

  return target.name === ROUTE_NAMES.join && typeof token === "string" ? token : undefined;
}
