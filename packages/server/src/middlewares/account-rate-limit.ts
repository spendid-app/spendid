import type { Context, MiddlewareHandler } from "hono";
import { createMiddleware } from "hono/factory";
import type { RouteRateAction } from "../routes/route-policy";
import { clientRateAddress } from "../utils/client-ip";
import { createLogger } from "../utils/logger";
import { rateLimitedException } from "../utils/rate-limiter";
import type { RateLimit, RateLimiter } from "../utils/rate-limiter";
import { MS_PER_MINUTE } from "../utils/time";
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

const SIGN_IN_SHAPED_RATE_RULE: AccountRateRule = {
  perAccount: { max: 5, windowMs: MS_PER_MINUTE },
  perIp: { max: 20, windowMs: MS_PER_MINUTE },
};

const DEFAULT_JOIN_RATE_RULE: AccountRateRule = SIGN_IN_SHAPED_RATE_RULE;

/**
 * Limits of the password changes.
 *
 * Each change checks the current password, which a stolen session would otherwise guess at will.
 */
const DEFAULT_PASSWORD_CHANGE_RATE_RULE: AccountRateRule = SIGN_IN_SHAPED_RATE_RULE;

/** Time over which the uploads of images are counted: short, so that an app sending a backlog of photos waits little. */
const UPLOAD_WINDOW_MS = 10 * MS_PER_MINUTE;

/**
 * Limits of the uploads of images, the receipt photos and the profile photo counted together.
 *
 * Each upload is decoded and re-encoded: an app that sends the photos it took offline fits in a few windows; a
 * stream of uploads that keeps the encoders busy does not.
 */
const DEFAULT_UPLOAD_RATE_RULE: AccountRateRule = {
  perAccount: { max: 50, windowMs: UPLOAD_WINDOW_MS },
  perIp: { max: 150, windowMs: UPLOAD_WINDOW_MS },
};

/**
 * Limits of the group creations, and of the changes of one's participant.
 *
 * Each one writes rows that nothing removes while the group stays. A user makes them one by one, by hand.
 */
const DEFAULT_LASTING_WRITE_RATE_RULE: AccountRateRule = {
  perAccount: { max: 50, windowMs: 10 * MS_PER_MINUTE },
  perIp: { max: 150, windowMs: 10 * MS_PER_MINUTE },
};

/**
 * Limits of the batches of mutations.
 *
 * An app sends its batches one after the other: 120 of them hold 6000 changes, or 120 successive edits of one expense,
 * which leave one per batch.
 */
const DEFAULT_MUTATION_RATE_RULE: AccountRateRule = {
  perAccount: { max: 120, windowMs: MS_PER_MINUTE },
  perIp: { max: 480, windowMs: MS_PER_MINUTE },
};

/**
 * Limits of the reads made page after page, counted together.
 *
 * The snapshot of a group that reached every default limit, photos included, takes 123 pages of the largest size, and 612
 * of the 100 rows that the web client asks for: it then waits for the next window, twice at most, and goes on.
 */
const DEFAULT_PAGE_READ_RATE_RULE: AccountRateRule = {
  perAccount: { max: 300, windowMs: MS_PER_MINUTE },
  perIp: { max: 1200, windowMs: MS_PER_MINUTE },
};

/** Limits of the reads of the list of groups, which an app reads again after what changes it. */
const DEFAULT_GROUP_LIST_RATE_RULE: AccountRateRule = {
  perAccount: { max: 60, windowMs: MS_PER_MINUTE },
  perIp: { max: 240, windowMs: MS_PER_MINUTE },
};

/**
 * Limits of the reads of the balances.
 *
 * The apps compute the balances they show from their local copy, and the sum over a full group holds SQLite for about
 * half a second: 10 of them take 5 seconds of a minute.
 */
const DEFAULT_BALANCES_RATE_RULE: AccountRateRule = {
  perAccount: { max: 10, windowMs: MS_PER_MINUTE },
  perIp: { max: 40, windowMs: MS_PER_MINUTE },
};

export const DEFAULT_ACCOUNT_RATE_RULES: AccountRateRules = {
  join: DEFAULT_JOIN_RATE_RULE,
  upload: DEFAULT_UPLOAD_RATE_RULE,
  "create-group": DEFAULT_LASTING_WRITE_RATE_RULE,
  "link-participant": DEFAULT_LASTING_WRITE_RATE_RULE,
  mutate: DEFAULT_MUTATION_RATE_RULE,
  "read-pages": DEFAULT_PAGE_READ_RATE_RULE,
  "list-groups": DEFAULT_GROUP_LIST_RATE_RULE,
  "read-balances": DEFAULT_BALANCES_RATE_RULE,
  "change-password": DEFAULT_PASSWORD_CHANGE_RATE_RULE,
};

export type AccountRateActionReader = (c: Context) => AccountRateAction | undefined;

export type AccountRateLimitSettings = {
  readonly rules: AccountRateRules;
  readonly limiter: RateLimiter;
  readonly trustProxy: boolean;
};

/**
 * Limits the requests of a route for each account and address, in memory.
 *
 * Installed behind the session check and in front of the route, so that a request that the route then refuses counts
 * too. A request beyond a limit is refused with 429 and a `retry-after` header. The account is counted first, and a
 * request it refuses does not count against the address: one account that insists would otherwise use up the limit of
 * everyone behind its address, which is the whole instance behind a proxy that is not trusted.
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
    const address = clientRateAddress(c, settings.trustProxy);
    const byAccount = settings.limiter.consume(`${action} account ${c.var.account.userId}`, rule.perAccount);
    const decision = byAccount.allowed ? settings.limiter.consume(`${action} ip ${address}`, rule.perIp) : byAccount;

    if (!decision.allowed) {
      const { retryAfterSeconds } = decision;

      log.debug("A request of an account is over its rate limit.", {
        action,
        userId: c.var.account.userId,
        retryAfterSeconds,
      });
      throw rateLimitedException(retryAfterSeconds);
    }

    await next();
  });
}
