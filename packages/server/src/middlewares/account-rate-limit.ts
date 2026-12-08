import type { MiddlewareHandler } from "hono";
import { createMiddleware } from "hono/factory";
import { clientIp } from "../utils/client-ip";
import { createLogger } from "../utils/logger";
import { longestWait, rateLimitedException } from "../utils/rate-limiter";
import type { RateLimit, RateLimiter } from "../utils/rate-limiter";
import { MS_PER_HOUR, MS_PER_MINUTE } from "../utils/time";
import type { AccountEnv } from "./session";

const log = createLogger("http");

/** Limits of a route of a signed-in account: per account, and per client address. */
export type AccountRateRule = {
  readonly perAccount: RateLimit;
  readonly perIp: RateLimit;
};

/** Limits of the joins through an invitation link, the shape of those of the sign-in: a few per account, more per address. */
export const DEFAULT_JOIN_RATE_RULE: AccountRateRule = {
  perAccount: {
    max: 5,
    windowMs: MS_PER_MINUTE,
  },
  perIp: {
    max: 20,
    windowMs: MS_PER_MINUTE,
  },
};

/**
 * Limits of the password changes, the shape of those of the sign-in.
 *
 * Each change checks the current password, which a stolen session would otherwise guess at will.
 */
export const DEFAULT_PASSWORD_CHANGE_RATE_RULE: AccountRateRule = {
  perAccount: {
    max: 5,
    windowMs: MS_PER_MINUTE,
  },
  perIp: {
    max: 20,
    windowMs: MS_PER_MINUTE,
  },
};

/**
 * Limits of the imports of a group, each of which writes a whole group in one transaction.
 *
 * Moving a few groups from one instance to another fits in a window; flooding the server with large imports does not.
 */
export const DEFAULT_IMPORT_RATE_RULE: AccountRateRule = {
  perAccount: {
    max: 10,
    windowMs: MS_PER_HOUR,
  },
  perIp: {
    max: 30,
    windowMs: MS_PER_HOUR,
  },
};

/** Settings of the rate limit of a route of a signed-in account. */
export type AccountRateLimitSettings = {
  readonly rule: AccountRateRule;
  readonly limiter: RateLimiter;
  /** Whether `X-Forwarded-For` gives the address of the client. */
  readonly trustProxy: boolean;
};

/**
 * Limits the requests of a route for each account and address, in memory.
 *
 * Installed behind the session check and in front of the route, so that a request that the route then refuses counts
 * too. A request beyond a limit is refused with 429 and a `retry-after` header.
 *
 * @param action - Name of the route in the keys of the counters, such as `join`, so that two routes count apart.
 * @param settings - Limits, the counter they are kept in, and how to read the client address.
 * @returns The middleware, to install on the route.
 */
export function limitAccountRequests(
  action: string,
  settings: AccountRateLimitSettings,
): MiddlewareHandler<AccountEnv> {
  return createMiddleware<AccountEnv>(async function checkAccountRateLimit(c, next): Promise<void> {
    const retryAfter = longestWait([
      settings.limiter.consume(`${action} account ${c.var.account.userId}`, settings.rule.perAccount),
      settings.limiter.consume(`${action} ip ${clientIp(c, settings.trustProxy)}`, settings.rule.perIp),
    ]);

    if (retryAfter !== undefined) {
      log.debug("A request of an account is over its rate limit.", {
        action,
        userId: c.var.account.userId,
        retryAfterSeconds: retryAfter,
      });
      throw rateLimitedException(retryAfter);
    }

    await next();
  });
}
