import type { Auth } from "better-auth";
import type { Context, MiddlewareHandler } from "hono";
import { createMiddleware } from "hono/factory";
import { ApiError } from "../utils/errors";
import type { RouteAccessReader } from "./route-access";

/**
 * Header in which a client names the account that a request is meant for, by its identifier.
 *
 * The tabs of a browser share one session, which may change account under a page left open.
 */
export const ACCOUNT_HEADER = "x-spendid-account";

type SignedInAccount = {
  readonly userId: string;
  readonly sessionId: string;
};

/** Hono environment of a route that needs an account: the account is in `c.var.account`. */
export type AccountEnv = {
  Variables: {
    account: SignedInAccount;
  };
};

/**
 * Refuses a request meant for another account than that of its session, before anything else is checked.
 *
 * A request without the header passes, whether it carries a bearer token or the cookie of a browser: only a client that
 * names the account is protected.
 */
function requireNamedAccount(c: Context, userId: string): void {
  const named = c.req.header(ACCOUNT_HEADER);

  if (named !== undefined && named !== userId) {
    throw new ApiError("account_mismatch", `The account of the session is not the one named in ${ACCOUNT_HEADER}.`);
  }
}

/**
 * Identifies the account of a request that better-auth then handles itself, without extending its session.
 *
 * better-auth reads the session again and answers with its own cookies: extending the session here would add a cookie
 * of its own to that answer, which a password change, which replaces the session, must not get.
 *
 * @returns The middleware, which sets `c.var.account`, and throws `unauthenticated` without a valid session and
 *   `account_mismatch` when the request is meant for another account.
 */
export function identifyAccount(auth: Auth): MiddlewareHandler<AccountEnv> {
  return createMiddleware<AccountEnv>(async function identifySession(c, next): Promise<void> {
    const session = await auth.api.getSession({ headers: c.req.raw.headers, query: { disableRefresh: true } });

    if (session === null) {
      throw new ApiError("unauthenticated", "This route needs a signed-in account.");
    }

    requireNamedAccount(c, session.user.id);
    c.set("account", { userId: session.user.id, sessionId: session.session.id });
    await next();
  });
}

/**
 * Refuses a request that better-auth then handles itself when it is meant for another account than that of its session.
 *
 * Unlike {@link identifyAccount}, it lets a request without a session through: signing out succeeds when the session has
 * already ended.
 *
 * @returns The middleware, which throws `account_mismatch` when the request is meant for another account.
 */
export function checkNamedAccount(auth: Auth): MiddlewareHandler {
  return createMiddleware(async function checkAccount(c, next): Promise<void> {
    const session = await auth.api.getSession({ headers: c.req.raw.headers, query: { disableRefresh: true } });

    if (session !== null) {
      requireNamedAccount(c, session.user.id);
    }

    await next();
  });
}

/**
 * Lets through only a request with a valid session: the web cookie or the bearer token of the mobile app.
 *
 * A route whose policy is public goes through without it. A revoked or expired session counts as none. When
 * better-auth extends the session, the refreshed cookie is sent with the response.
 *
 * @param accessOf - Reads the access that a request needs, from the policy of its route.
 * @returns The middleware, which sets `c.var.account`, and throws `unauthenticated` without a valid session and
 *   `account_mismatch` when the request is meant for another account.
 */
export function requireAccount(auth: Auth, accessOf: RouteAccessReader): MiddlewareHandler<AccountEnv> {
  return createMiddleware<AccountEnv>(async function checkSession(c, next): Promise<void> {
    if (accessOf(c) === undefined) {
      await next();

      return;
    }

    const { headers, response } = await auth.api.getSession({ headers: c.req.raw.headers, returnHeaders: true });

    if (response === null) {
      throw new ApiError("unauthenticated", "This route needs a signed-in account.");
    }

    requireNamedAccount(c, response.user.id);
    c.set("account", { userId: response.user.id, sessionId: response.session.id });
    await next();

    for (const cookie of headers.getSetCookie()) {
      c.res.headers.append("set-cookie", cookie);
    }
  });
}
