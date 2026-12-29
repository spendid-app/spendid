import { delay } from "es-toolkit";
import { MAX_RATE_LIMIT_RETRIES, MAX_RATE_LIMIT_WAIT_MS } from "../config/api";
import { ApiError } from "./errors";

/** How long to wait before the same request may pass, `undefined` when it is not worth waiting for. */
function waitOf(error: unknown): number | undefined {
  const waitMs = error instanceof ApiError ? error.retryAfterMs : undefined;

  return waitMs !== undefined && waitMs <= MAX_RATE_LIMIT_WAIT_MS ? waitMs : undefined;
}

/**
 * Sends one of the many requests of a long task, and again when the server refuses it for coming after too many others.
 *
 * The server says how long to wait. Waiting here keeps what the task did already: started again from its beginning, a
 * long one would reach the limit at the same place each time.
 *
 * @param send - Sends the request, once per call.
 * @returns The answer.
 * @throws {ApiError} Another failure, a wait longer than {@link MAX_RATE_LIMIT_WAIT_MS}, or one refusal more than
 *   {@link MAX_RATE_LIMIT_RETRIES}.
 */
export async function sendWithinRateLimit<T>(send: () => Promise<T>): Promise<T> {
  for (let retries = 0; ; retries += 1) {
    try {
      return await send();
    } catch (error) {
      const waitMs = waitOf(error);

      if (waitMs === undefined || retries === MAX_RATE_LIMIT_RETRIES) {
        throw error;
      }

      await delay(waitMs);
    }
  }
}
