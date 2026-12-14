import { expect } from "bun:test";
import { errorCode } from "./error-body";

/**
 * Checks that a response refuses a request for its rate limit.
 *
 * @param response - Response to read, which consumes its body.
 * @param retryAfter - Exact `retry-after` header, any positive number of seconds when omitted.
 */
export async function expectRateLimited(response: Response | undefined, retryAfter?: string): Promise<void> {
  expect(response?.status).toBe(429);

  if (retryAfter === undefined) {
    expect(Number(response?.headers.get("retry-after"))).toBeGreaterThan(0);
  } else {
    expect(response?.headers.get("retry-after")).toBe(retryAfter);
  }

  expect(await errorCode(response ?? new Response())).toBe("rate_limited");
}
