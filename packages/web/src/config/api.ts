/** Path under which the server serves its versioned API. */
export const API_BASE_PATH = "/v1";

/** Path under which the server serves its authentication routes, which the development server forwards too. */
export const AUTH_BASE_PATH = "/auth";

/** Path, under the versioned API, of the profile of the account that the session belongs to. */
export const PROFILE_PATH = "/users/me";

/** Header that names the account a request is meant for; the server refuses it when the session is another one's. */
export const ACCOUNT_HEADER = "x-spendid-account";

/** Server that the development server forwards the API to, unless `SPENDID_API_URL` names another one. */
export const DEFAULT_DEV_API_URL = "http://localhost:3000";

/** Statuses of a reverse proxy that could not reach the server behind it. */
export const GATEWAY_STATUSES: ReadonlySet<number> = new Set([502, 503, 504]);

/** First of the statuses by which a server, or a proxy, says that the failure is its own. */
export const FIRST_SERVER_FAILURE_STATUS = 500;

/** The other statuses of a request that may succeed later: it took too long, or came after too many others. */
export const LATER_STATUSES: ReadonlySet<number> = new Set([408, 429]);

/**
 * How long a request waits for the whole of its answer, in milliseconds.
 *
 * Past it, the server counts as unreachable: a network that drops may leave a request without an answer for ever.
 */
export const REQUEST_TIMEOUT_MS = 20_000;

/** The same limit for a request that sends a file, which a slow network takes longer to carry. */
export const UPLOAD_TIMEOUT_MS = 2 * 60 * 1000;

/**
 * Longest wait, in milliseconds, before a request that came after too many others is sent again.
 *
 * It is the window over which the server counts the requests of a synchronization.
 */
export const MAX_RATE_LIMIT_WAIT_MS = 60_000;

/** How many times in a row such a request is sent again: the other devices of the account may use up its limit. */
export const MAX_RATE_LIMIT_RETRIES = 3;

/** How long the description of the instance stays fresh before it is read again. */
export const SERVER_INFO_STALE_MS = 5 * 60 * 1000;
