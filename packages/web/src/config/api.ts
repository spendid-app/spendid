/** Path under which the server serves its versioned API. */
export const API_BASE_PATH = "/v1";

/** Path under which the server serves its authentication routes. */
export const AUTH_BASE_PATH = "/auth";

/** Server that the development server forwards the API to, unless `SPENDID_API_URL` names another one. */
export const DEFAULT_DEV_API_URL = "http://localhost:3000";

/** Statuses of a reverse proxy that could not reach the server behind it. */
export const GATEWAY_STATUSES: ReadonlySet<number> = new Set([502, 503, 504]);

/** How long the description of the instance stays fresh before it is read again. */
export const SERVER_INFO_STALE_MS = 5 * 60 * 1000;

/** Routes of the authentication API, under {@link AUTH_BASE_PATH}. */
export const AUTH_ROUTES = {
  signIn: "/sign-in/email",
  signUp: "/sign-up/email",
  signOut: "/sign-out",
  requestPasswordReset: "/request-password-reset",
  resetPassword: "/reset-password",
} as const;
