import type { Context, MiddlewareHandler } from "hono";
import { createMiddleware } from "hono/factory";
import { HTTPException } from "hono/http-exception";
import { clientIp } from "../utils/client-ip";
import type { RateDecision, RateLimit, RateLimiter } from "../utils/rate-limiter";

/** Limits of one route: per client address, and per account named by the `email` of the body. */
type AuthRateRule = {
  readonly perIp: RateLimit;
  /** Absent for a route whose body names no account. */
  readonly perAccount?: RateLimit;
};

/** Limits of the authentication routes, keyed by their path under the authentication prefix. */
export type AuthRateRules = Readonly<Record<string, AuthRateRule>>;

const MINUTE_MS = 60_000;

/** Limits of the routes that guess or spend a password or send an e-mail: sign-in, sign-up, reset, verification. */
export const DEFAULT_AUTH_RATE_RULES: AuthRateRules = {
  "/sign-in/email": {
    perIp: {
      max: 20,
      windowMs: MINUTE_MS,
    },
    perAccount: {
      max: 5,
      windowMs: MINUTE_MS,
    },
  },
  "/sign-up/email": {
    perIp: {
      max: 5,
      windowMs: MINUTE_MS,
    },
    perAccount: {
      max: 3,
      windowMs: MINUTE_MS,
    },
  },
  "/request-password-reset": {
    perIp: {
      max: 5,
      windowMs: MINUTE_MS,
    },
    perAccount: {
      max: 3,
      windowMs: 15 * MINUTE_MS,
    },
  },
  "/reset-password": {
    perIp: {
      max: 5,
      windowMs: MINUTE_MS,
    },
  },
  "/send-verification-email": {
    perIp: {
      max: 5,
      windowMs: MINUTE_MS,
    },
    perAccount: {
      max: 3,
      windowMs: 15 * MINUTE_MS,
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
      const [path, rule] = matched;
      const account = rule.perAccount === undefined ? undefined : await accountOf(c.req.raw);
      const decisions = [settings.limiter.consume(`${path} ip ${clientIp(c, settings.trustProxy)}`, rule.perIp)];

      if (account !== undefined && rule.perAccount !== undefined) {
        decisions.push(settings.limiter.consume(`${path} account ${account}`, rule.perAccount));
      }

      const retryAfter = longestWait(decisions);

      if (retryAfter !== undefined) {
        throw new HTTPException(429, { res: new Response(null, { headers: { "retry-after": String(retryAfter) } }) });
      }
    }

    await next();
  });
}
