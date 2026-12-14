import type { LocationQueryValue } from "vue-router";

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
