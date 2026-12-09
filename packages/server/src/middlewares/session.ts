import type { Auth } from "better-auth";
import type { MiddlewareHandler } from "hono";
import { createMiddleware } from "hono/factory";
import { ApiError } from "../utils/errors";
import type { RouteAccessReader } from "./route-access";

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
 * Identifies the account of a request that better-auth then handles itself, without extending its session.
 *
 * better-auth reads the session again and answers with its own cookies: extending the session here would add a cookie
 * of its own to that answer, which a password change, which replaces the session, must not get.
 *
 * @returns The middleware, which sets `c.var.account` and throws `unauthenticated` without a valid session.
 */
export function identifyAccount(auth: Auth): MiddlewareHandler<AccountEnv> {
  return createMiddleware<AccountEnv>(async function identifySession(c, next): Promise<void> {
    const session = await auth.api.getSession({
      headers: c.req.raw.headers,
      query: { disableRefresh: true },
    });

    if (session === null) {
      throw new ApiError("unauthenticated", "This route needs a signed-in account.");
    }

    c.set("account", {
      userId: session.user.id,
      sessionId: session.session.id,
    });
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
 * @returns The middleware, which sets `c.var.account` and throws `unauthenticated` without a valid session.
 */
export function requireAccount(auth: Auth, accessOf: RouteAccessReader): MiddlewareHandler<AccountEnv> {
  return createMiddleware<AccountEnv>(async function checkSession(c, next): Promise<void> {
    if (accessOf(c) === undefined) {
      await next();

      return;
    }

    const { headers, response } = await auth.api.getSession({
      headers: c.req.raw.headers,
      returnHeaders: true,
    });

    if (response === null) {
      throw new ApiError("unauthenticated", "This route needs a signed-in account.");
    }

    c.set("account", {
      userId: response.user.id,
      sessionId: response.session.id,
    });
    await next();

    for (const cookie of headers.getSetCookie()) {
      c.res.headers.append("set-cookie", cookie);
    }
  });
}
