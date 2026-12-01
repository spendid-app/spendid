import type { MiddlewareHandler } from "hono";
import { createMiddleware } from "hono/factory";
import { clientIp } from "../utils/client-ip";
import { longestWait, rateLimitedException } from "../utils/rate-limiter";
import type { RateLimit, RateLimiter } from "../utils/rate-limiter";
import { MS_PER_MINUTE } from "../utils/time";
import type { AccountEnv } from "./session";

/** Path, relative to the versioned API, of the join through an invitation link. */
export const JOIN_PATH = "/invitations/:token/join";

/** Limits of the joins through an invitation link: per signed-in account, and per client address. */
export type JoinRateRule = {
  readonly perAccount: RateLimit;
  readonly perIp: RateLimit;
};

/** Limits of the joins, the shape of those of the sign-in: a few per account, more per address. */
export const DEFAULT_JOIN_RATE_RULE: JoinRateRule = {
  perAccount: {
    max: 5,
    windowMs: MS_PER_MINUTE,
  },
  perIp: {
    max: 20,
    windowMs: MS_PER_MINUTE,
  },
};

/** Settings of the rate limit of the joins. */
export type JoinRateLimitSettings = {
  readonly rule: JoinRateRule;
  readonly limiter: RateLimiter;
  /** Whether `X-Forwarded-For` gives the address of the client. */
  readonly trustProxy: boolean;
};

/**
 * Limits the joins through an invitation link of each account and address, in memory.
 *
 * Installed behind the session check and in front of the check of the token, so that a join with an unknown or
 * revoked token counts too: guessing tokens costs as much as joining. A join beyond a limit is refused with 429 and a
 * `retry-after` header.
 *
 * @param settings - Limits, the counter they are kept in, and how to read the client address.
 * @returns The middleware, to install on the join route.
 */
export function limitJoins(settings: JoinRateLimitSettings): MiddlewareHandler<AccountEnv> {
  return createMiddleware<AccountEnv>(async function checkJoinRateLimit(c, next): Promise<void> {
    const retryAfter = longestWait([
      settings.limiter.consume(`join account ${c.var.account.userId}`, settings.rule.perAccount),
      settings.limiter.consume(`join ip ${clientIp(c, settings.trustProxy)}`, settings.rule.perIp),
    ]);

    if (retryAfter !== undefined) {
      throw rateLimitedException(retryAfter);
    }

    await next();
  });
}
