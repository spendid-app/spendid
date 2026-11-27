/** Largest number of requests a key may make in a window. */
export type RateLimit = {
  readonly max: number;
  readonly windowMs: number;
};

/** Outcome of a request counted by the rate limiter. */
export type RateDecision =
  | { readonly allowed: true }
  | {
      readonly allowed: false;
      /** Whole seconds until the window of the key ends, at least 1. */
      readonly retryAfterSeconds: number;
    };

type Window = {
  count: number;
  readonly endsAt: number;
};

const MS_PER_SECOND = 1000;

/** Reads the current time, in milliseconds since the epoch. */
export type Clock = () => number;

/**
 * Counts requests per key in fixed windows, in the memory of the process.
 *
 * A key is any string: an IP address or an account, prefixed by the rule it belongs to. Each server instance counts
 * on its own. Ended windows are dropped as time passes, so the memory holds only the keys seen within one window.
 */
export class RateLimiter {
  readonly #windows = new Map<string, Window>();
  readonly #now: Clock;
  #nextSweepAt = 0;

  /** @param now - Clock of the windows, `Date.now` by default. */
  constructor(now: Clock = Date.now) {
    this.#now = now;
  }

  /**
   * Counts one request of a key, and tells whether it stays within its limit.
   *
   * A refused request is counted too, so a client that keeps retrying does not shorten its wait.
   *
   * @param key - Who makes the request, with the rule it falls under.
   * @param limit - Limit of the rule.
   * @returns Whether the request is allowed, and otherwise how long to wait.
   */
  consume(key: string, limit: RateLimit): RateDecision {
    const now = this.#now();

    this.#sweep(now, limit.windowMs);

    const current = this.#windows.get(key);
    const window = current === undefined || current.endsAt <= now ? this.#open(key, now, limit) : current;

    window.count += 1;

    if (window.count <= limit.max) {
      return { allowed: true };
    }

    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((window.endsAt - now) / MS_PER_SECOND)),
    };
  }

  #open(key: string, now: number, limit: RateLimit): Window {
    const window: Window = {
      count: 0,
      endsAt: now + limit.windowMs,
    };

    this.#windows.set(key, window);

    return window;
  }

  #sweep(now: number, windowMs: number): void {
    if (now < this.#nextSweepAt) {
      return;
    }

    for (const [key, window] of this.#windows) {
      if (window.endsAt <= now) {
        this.#windows.delete(key);
      }
    }

    this.#nextSweepAt = now + windowMs;
  }
}
