import type { Context, MiddlewareHandler } from "hono";
import { createMiddleware } from "hono/factory";
import type { AccountLimitCheck } from "../auth/auth";
import {
  REQUEST_PASSWORD_RESET_PATH,
  RESET_PASSWORD_PATH,
  SEND_VERIFICATION_EMAIL_PATH,
  SIGN_IN_PATH,
  SIGN_UP_PATH,
} from "../auth/paths";
import { clientRateAddress } from "../utils/client-ip";
import { createLogger } from "../utils/logger";
import { rateLimitedException } from "../utils/rate-limiter";
import type { RateDecision, RateLimit, RateLimiter } from "../utils/rate-limiter";
import { MS_PER_MINUTE } from "../utils/time";

const log = createLogger("auth");

/** Limits of one route: per client address, and per account named by the `email` of the body. */
type AuthRateRule = {
  readonly perIp: RateLimit;
  /** Absent for a route whose body names no account. */
  readonly perAccount?: RateLimit;
};

/** Limits of the authentication routes, keyed by their path under the authentication prefix. */
export type AuthRateRules = Readonly<Record<string, AuthRateRule>>;

const QUARTER_HOUR_MS = 15 * MS_PER_MINUTE;

/** Limits of the routes that guess or spend a password or send an e-mail: sign-in, sign-up, reset, verification. */
export const DEFAULT_AUTH_RATE_RULES: AuthRateRules = {
  [SIGN_IN_PATH]: { perIp: { max: 20, windowMs: MS_PER_MINUTE }, perAccount: { max: 5, windowMs: MS_PER_MINUTE } },
  [SIGN_UP_PATH]: { perIp: { max: 5, windowMs: MS_PER_MINUTE }, perAccount: { max: 3, windowMs: MS_PER_MINUTE } },
  [REQUEST_PASSWORD_RESET_PATH]: {
    perIp: { max: 5, windowMs: MS_PER_MINUTE },
    perAccount: { max: 3, windowMs: QUARTER_HOUR_MS },
  },
  [RESET_PASSWORD_PATH]: {
    perIp: { max: 5, windowMs: MS_PER_MINUTE },
  },
  [SEND_VERIFICATION_EMAIL_PATH]: {
    perIp: { max: 5, windowMs: MS_PER_MINUTE },
    perAccount: { max: 3, windowMs: QUARTER_HOUR_MS },
  },
};

export type AuthRateLimitSettings = {
  /** Path of the authentication routes, such as `/auth`. */
  readonly prefix: string;
  readonly rules: AuthRateRules;
  readonly limiter: RateLimiter;
  readonly trustProxy: boolean;
};

function ruleOf(c: Context, settings: AuthRateLimitSettings): readonly [string, AuthRateRule] | undefined {
  const path = c.req.path.slice(settings.prefix.length);
  const rule = Object.hasOwn(settings.rules, path) ? settings.rules[path] : undefined;

  return rule === undefined ? undefined : [path, rule];
}

function accountOf(body: unknown): string | undefined {
  return typeof body === "object" && body !== null && "email" in body && typeof body.email === "string"
    ? body.email.trim().toLowerCase()
    : undefined;
}

function refuseOverLimit(route: string, decision: RateDecision): void {
  if (!decision.allowed) {
    const { retryAfterSeconds } = decision;

    log.debug("An authentication request is over its rate limit.", { route, retryAfterSeconds });
    throw rateLimitedException(retryAfterSeconds);
  }
}

/**
 * Limits the sign-ins, sign-ups, password resets and verification e-mails of each address, in memory.
 *
 * A request beyond the limit is refused with 429 and a `retry-after` header, before better-auth reads it.
 *
 * @param settings - Limits, the counter they are kept in, and how to read the client address.
 * @returns The middleware, to install on the authentication routes.
 */
export function limitAuthRequests(settings: AuthRateLimitSettings): MiddlewareHandler {
  return createMiddleware(async function checkRateLimit(c, next): Promise<void> {
    const matched = c.req.method === "POST" ? ruleOf(c, settings) : undefined;

    if (matched !== undefined) {
      const [path, rule] = matched;

      refuseOverLimit(
        path,
        settings.limiter.consume(`${path} ip ${clientRateAddress(c, settings.trustProxy)}`, rule.perIp),
      );
    }

    await next();
  });
}

/**
 * Limits the same requests for each account named by the `email` of their body, in memory.
 *
 * It reads the body that better-auth parsed, so that every encoding better-auth accepts counts.
 *
 * @param rules - Limits of the authentication routes.
 * @param limiter - Counter the limits are kept in.
 * @returns The check, to run on each request before better-auth handles it; it refuses with 429 as the address does.
 */
export function limitAuthAccounts(rules: AuthRateRules, limiter: RateLimiter): AccountLimitCheck {
  return function checkAccountRateLimit(path, body): void {
    const limit = Object.hasOwn(rules, path) ? rules[path]?.perAccount : undefined;
    const account = limit === undefined ? undefined : accountOf(body);

    if (limit !== undefined && account !== undefined) {
      refuseOverLimit(path, limiter.consume(`${path} account ${account}`, limit));
    }
  };
}
