import type { Context, MiddlewareHandler, Next } from "hono";
import { createMiddleware } from "hono/factory";
import { HTTPException } from "hono/http-exception";
import { ApiError } from "../utils/errors";
import { createLogger } from "../utils/logger";
import { rateLimitedException } from "../utils/rate-limiter";
import { MS_PER_MINUTE, MS_PER_SECOND } from "../utils/time";
import { countRaisedBody } from "./body-limit";
import type { BodyLimitEnv } from "./body-limit";
import type { AccountEnv } from "./session";

const log = createLogger("http");

/** Seconds after which an import refused for want of a place may be sent again. */
const RETRY_AFTER_SECONDS = 30;

/** Bounds of the bodies of the imports being received. */
export type ReceptionBounds = {
  /** Bodies received at once, all accounts together. */
  readonly maxReceptions: number;
  /** Longest reception of a body, in milliseconds. */
  readonly maxDurationMs: number;
};

const DEFAULT_RECEPTION_BOUNDS: ReceptionBounds = { maxReceptions: 3, maxDurationMs: 5 * MS_PER_MINUTE };

type ImportEnv = AccountEnv & BodyLimitEnv;

/**
 * Admits the imports of a server, in the memory of the process: a few are received at once, one is processed.
 *
 * An account has one body being received at most, and the only place of the processing is taken once a body is there,
 * so that nobody waits for the connection of another account. A request without a place is refused with 429
 * `rate_limited` and a `retry-after` header rather than put on hold, since the server would keep its body meanwhile.
 */
export class ImportAdmission {
  readonly #bounds: ReceptionBounds;
  readonly #receiving = new Set<string>();
  #processing = false;

  constructor(bounds: ReceptionBounds = DEFAULT_RECEPTION_BOUNDS) {
    this.#bounds = bounds;
  }

  /** Refuses an import that has no place now; in front of the rate limit, so that this refusal does not count. */
  refuseWithoutPlace(): MiddlewareHandler<AccountEnv> {
    return createMiddleware<AccountEnv>(async (c, next): Promise<void> => {
      this.#assertPlace(c.var.account.userId);

      await next();
    });
  }

  /** Receives the body of an import, then processes it alone; behind the rate limit, in front of any other reader. */
  receiveThenProcess(): MiddlewareHandler<ImportEnv> {
    return createMiddleware<ImportEnv>(async (c, next): Promise<void> => {
      await this.#receive(c);
      await this.#process(next);
    });
  }

  #assertPlace(userId: string): void {
    if (this.#processing || this.#receiving.has(userId) || this.#receiving.size >= this.#bounds.maxReceptions) {
      log.debug("An import is refused: it has no place now.", {
        userId,
        processing: this.#processing,
        receiving: this.#receiving.size,
      });
      throw rateLimitedException(RETRY_AFTER_SECONDS);
    }
  }

  async #receive(c: Context<ImportEnv>): Promise<void> {
    const { userId } = c.var.account;

    this.#assertPlace(userId);
    this.#receiving.add(userId);

    try {
      await receiveWithin(c, this.#bounds.maxDurationMs);
    } finally {
      this.#receiving.delete(userId);
    }
  }

  async #process(next: Next): Promise<void> {
    if (this.#processing) {
      log.debug("An import is refused once received: another one is being processed.");
      throw rateLimitedException(RETRY_AFTER_SECONDS);
    }

    this.#processing = true;

    try {
      await next();
    } finally {
      this.#processing = false;
    }
  }
}

/**
 * Reads a whole body, which the request then keeps, under the limit of its route.
 *
 * @throws {HTTPException} 413 for a body beyond the limit.
 * @throws {ApiError} `invalid_request` for a body whose sender went away.
 */
async function receiveBody(c: Context<ImportEnv>): Promise<void> {
  try {
    await countRaisedBody(c, c.var.bodyLimit, async () => {
      await c.req.text();
    });
  } catch (error) {
    if (error instanceof HTTPException) {
      throw error;
    }

    throw new ApiError("invalid_request", "The body was not received in full.");
  }

  // The body is counted and kept: the check of the other routes, further down, has nothing left to read.
  c.set("bodyLimit", undefined);
}

async function receiveWithin(c: Context<ImportEnv>, maxDurationMs: number): Promise<void> {
  const expired = Promise.withResolvers<never>();
  const timer = setTimeout(() => {
    expired.reject(
      new ApiError("invalid_request", `The body was not received within ${maxDurationMs / MS_PER_SECOND} seconds.`),
    );
  }, maxDurationMs);

  try {
    await Promise.race([receiveBody(c), expired.promise]);
  } finally {
    clearTimeout(timer);
  }
}
