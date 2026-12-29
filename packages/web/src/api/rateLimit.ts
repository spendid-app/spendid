import { delay } from "es-toolkit";
import { MAX_RATE_LIMIT_RETRIES, MAX_RATE_LIMIT_WAIT_MS } from "../config/api";
import { ApiError } from "./errors";

/** Waits for a duration in milliseconds. */
export type Wait = (durationMs: number) => Promise<void>;

/** How long to wait before a request over a rate limit may pass, `undefined` when it is not worth waiting for. */
function waitOf(error: unknown): number | undefined {
  if (!(error instanceof ApiError) || error.failure.kind !== "rejected" || error.failure.code !== "rate_limited") {
    return undefined;
  }

  const { retryAfterMs } = error;

  return retryAfterMs !== undefined && retryAfterMs <= MAX_RATE_LIMIT_WAIT_MS ? retryAfterMs : undefined;
}

/**
 * Sends one of the many requests of a long task, and again when the server refuses it for coming after too many others.
 *
 * The server says how long to wait. Waiting here keeps what the task did already: started again from its beginning, a
 * long one would reach the limit at the same place each time.
 *
 * @param send - Sends the request, once per call.
 * @param wait - Waits before the request is sent again, and throws to give it up.
 * @returns The answer.
 * @throws {ApiError} Another failure, a wait longer than {@link MAX_RATE_LIMIT_WAIT_MS}, or one refusal more than
 *   {@link MAX_RATE_LIMIT_RETRIES}.
 */
export async function sendWithinRateLimit<T>(send: () => Promise<T>, wait: Wait = delay): Promise<T> {
  for (let retries = 0; ; retries += 1) {
    try {
      return await send();
    } catch (error) {
      const waitMs = waitOf(error);

      if (waitMs === undefined || retries === MAX_RATE_LIMIT_RETRIES) {
        throw error;
      }

      await wait(waitMs);
    }
  }
}
