import type { Auth } from "better-auth";
import type { MiddlewareHandler } from "hono";
import { createMiddleware } from "hono/factory";
import { ApiError } from "../utils/errors";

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
 * Lets through only a request with a valid session: the web cookie or the bearer token of the mobile app.
 *
 * A revoked or expired session counts as none. When better-auth extends the session, the refreshed cookie is sent
 * with the response.
 *
 * @param auth - better-auth instance of the server.
 * @returns The middleware, which sets `c.var.account` and throws `unauthenticated` without a valid session.
 */
export function requireAccount(auth: Auth): MiddlewareHandler<AccountEnv> {
  return createMiddleware<AccountEnv>(async function checkSession(c, next): Promise<void> {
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
