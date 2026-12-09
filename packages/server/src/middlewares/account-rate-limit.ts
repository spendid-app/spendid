import type { Context, MiddlewareHandler } from "hono";
import { createMiddleware } from "hono/factory";
import type { RouteRateAction } from "../routes/route-policy";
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

/** What the limits of the signed-in accounts count: the actions of the routes, and the password change. */
type AccountRateAction = RouteRateAction | "change-password";

/** Limits of every action, which the configuration of the accounts replaces as a whole. */
export type AccountRateRules = Readonly<Record<AccountRateAction, AccountRateRule>>;

/** Limits of the joins through an invitation link, the shape of those of the sign-in: a few per account, more per address. */
const DEFAULT_JOIN_RATE_RULE: AccountRateRule = {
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
const DEFAULT_PASSWORD_CHANGE_RATE_RULE: AccountRateRule = {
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
const DEFAULT_IMPORT_RATE_RULE: AccountRateRule = {
  perAccount: {
    max: 10,
    windowMs: MS_PER_HOUR,
  },
  perIp: {
    max: 30,
    windowMs: MS_PER_HOUR,
  },
};

/**
 * Limits of the exports, the JSON and CSV exports of a group and the export of an account counted together.
 *
 * Each export reads a whole group, or every group of the account: saving each group of an account fits in a window;
 * reading them over and over does not.
 */
const DEFAULT_EXPORT_RATE_RULE: AccountRateRule = {
  perAccount: {
    max: 30,
    windowMs: MS_PER_HOUR,
  },
  perIp: {
    max: 100,
    windowMs: MS_PER_HOUR,
  },
};

/** Time over which the uploads of images are counted: short, so that an app sending a backlog of photos waits little. */
const UPLOAD_WINDOW_MS = 10 * MS_PER_MINUTE;

/**
 * Limits of the uploads of images, the receipt photos and the profile photo counted together.
 *
 * Each upload is decoded and re-encoded: an app that sends the photos it took offline fits in a few windows; a
 * stream of uploads that keeps the encoders busy does not.
 */
const DEFAULT_UPLOAD_RATE_RULE: AccountRateRule = {
  perAccount: {
    max: 50,
    windowMs: UPLOAD_WINDOW_MS,
  },
  perIp: {
    max: 150,
    windowMs: UPLOAD_WINDOW_MS,
  },
};

/** Limits of the signed-in accounts by default. */
export const DEFAULT_ACCOUNT_RATE_RULES: AccountRateRules = {
  join: DEFAULT_JOIN_RATE_RULE,
  import: DEFAULT_IMPORT_RATE_RULE,
  export: DEFAULT_EXPORT_RATE_RULE,
  upload: DEFAULT_UPLOAD_RATE_RULE,
  "change-password": DEFAULT_PASSWORD_CHANGE_RATE_RULE,
};

/** Gives the action that a request counts under, `undefined` when it is not limited. */
export type AccountRateActionReader = (c: Context) => AccountRateAction | undefined;

/** Settings of the rate limit of a route of a signed-in account. */
export type AccountRateLimitSettings = {
  readonly rules: AccountRateRules;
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
 * @param actionOf - Action the request counts under, which names it in the keys of the counters so that two actions
 *   count apart; a request without one is not limited.
 * @param settings - Limits, the counter they are kept in, and how to read the client address.
 * @returns The middleware, to install on the route.
 */
export function limitAccountRequests(
  actionOf: AccountRateActionReader,
  settings: AccountRateLimitSettings,
): MiddlewareHandler<AccountEnv> {
  return createMiddleware<AccountEnv>(async function checkAccountRateLimit(c, next): Promise<void> {
    const action = actionOf(c);

    if (action === undefined) {
      await next();

      return;
    }

    const rule = settings.rules[action];
    const retryAfter = longestWait([
      settings.limiter.consume(`${action} account ${c.var.account.userId}`, rule.perAccount),
      settings.limiter.consume(`${action} ip ${clientIp(c, settings.trustProxy)}`, rule.perIp),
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
