import type { Context, MiddlewareHandler } from "hono";
import { createMiddleware } from "hono/factory";
import { HTTPException } from "hono/http-exception";
import { ERROR_CODES } from "@spendid/shared";
import {
  REQUEST_PASSWORD_RESET_PATH,
  RESET_PASSWORD_PATH,
  SEND_VERIFICATION_EMAIL_PATH,
  SIGN_IN_PATH,
  SIGN_UP_PATH,
} from "../auth/paths";
import { clientIp } from "../utils/client-ip";
import type { RateDecision, RateLimit, RateLimiter } from "../utils/rate-limiter";
import { MS_PER_MINUTE } from "../utils/time";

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
  [SIGN_IN_PATH]: {
    perIp: {
      max: 20,
      windowMs: MS_PER_MINUTE,
    },
    perAccount: {
      max: 5,
      windowMs: MS_PER_MINUTE,
    },
  },
  [SIGN_UP_PATH]: {
    perIp: {
      max: 5,
      windowMs: MS_PER_MINUTE,
    },
    perAccount: {
      max: 3,
      windowMs: MS_PER_MINUTE,
    },
  },
  [REQUEST_PASSWORD_RESET_PATH]: {
    perIp: {
      max: 5,
      windowMs: MS_PER_MINUTE,
    },
    perAccount: {
      max: 3,
      windowMs: QUARTER_HOUR_MS,
    },
  },
  [RESET_PASSWORD_PATH]: {
    perIp: {
      max: 5,
      windowMs: MS_PER_MINUTE,
    },
  },
  [SEND_VERIFICATION_EMAIL_PATH]: {
    perIp: {
      max: 5,
      windowMs: MS_PER_MINUTE,
    },
    perAccount: {
      max: 3,
      windowMs: QUARTER_HOUR_MS,
    },
  },
};

/** Settings of the rate limit of the authentication routes. */
export type AuthRateLimitSettings = {
  /** Path of the authentication routes, such as `/auth`. */
  readonly prefix: string;
  readonly rules: AuthRateRules;
  readonly limiter: RateLimiter;
  /** Whether `X-Forwarded-For` gives the address of the client. */
  readonly trustProxy: boolean;
};

function ruleOf(c: Context, settings: AuthRateLimitSettings): readonly [string, AuthRateRule] | undefined {
  const path = c.req.path.slice(settings.prefix.length);
  const rule = Object.hasOwn(settings.rules, path) ? settings.rules[path] : undefined;

  return rule === undefined ? undefined : [path, rule];
}

async function accountOf(request: Request): Promise<string | undefined> {
  try {
    const body: unknown = await request.clone().json();

    return typeof body === "object" && body !== null && "email" in body && typeof body.email === "string"
      ? body.email.trim().toLowerCase()
      : undefined;
  } catch {
    return undefined;
  }
}

function longestWait(decisions: readonly RateDecision[]): number | undefined {
  const waits = decisions.flatMap((decision) => (decision.allowed ? [] : [decision.retryAfterSeconds]));

  return waits.length === 0 ? undefined : Math.max(...waits);
}

/** Counts the request against the limit of its address, and of its account when the rule has one. */
async function consumeLimits(
  c: Context,
  settings: AuthRateLimitSettings,
  [path, rule]: readonly [string, AuthRateRule],
): Promise<RateDecision[]> {
  const account = rule.perAccount === undefined ? undefined : await accountOf(c.req.raw);
  const decisions = [settings.limiter.consume(`${path} ip ${clientIp(c, settings.trustProxy)}`, rule.perIp)];

  if (account !== undefined && rule.perAccount !== undefined) {
    decisions.push(settings.limiter.consume(`${path} account ${account}`, rule.perAccount));
  }

  return decisions;
}

function rateLimitedException(retryAfterSeconds: number): HTTPException {
  return new HTTPException(ERROR_CODES.rate_limited.httpStatus, {
    res: new Response(null, { headers: { "retry-after": String(retryAfterSeconds) } }),
  });
}

/**
 * Limits the sign-ins, sign-ups, password resets and verification e-mails of each address and account, in memory.
 *
 * A request beyond a limit is refused with 429 and a `retry-after` header, before better-auth reads it.
 *
 * @param settings - Limits, the counter they are kept in, and how to read the client address.
 * @returns The middleware, to install on the authentication routes.
 */
export function limitAuthRequests(settings: AuthRateLimitSettings): MiddlewareHandler {
  return createMiddleware(async function checkRateLimit(c, next): Promise<void> {
    const matched = c.req.method === "POST" ? ruleOf(c, settings) : undefined;

    if (matched !== undefined) {
      const retryAfter = longestWait(await consumeLimits(c, settings, matched));

      if (retryAfter !== undefined) {
        throw rateLimitedException(retryAfter);
      }
    }

    await next();
  });
}
