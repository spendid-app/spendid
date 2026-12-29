import { getProfile } from "@spendid/client";
import { http } from "msw";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { ApiError } from "../../api/errors";
import { sendWithinRateLimit } from "../../api/rateLimit";
import { MAX_RATE_LIMIT_RETRIES, MAX_RATE_LIMIT_WAIT_MS } from "../../config/api";
import { API_URL, rateLimitedResponse, useMockedApi } from "../support/api";

const server = useMockedApi();

function refusal(retryAfterMs: number): ApiError {
  return new ApiError({ kind: "rejected", code: "rate_limited" }, retryAfterMs);
}

test("a refused request carries the wait that the server asks for", async () => {
  server.use(http.get(`${API_URL}/users/me`, () => rateLimitedResponse(30)));

  await expect(getProfile({ throwOnError: true })).rejects.toMatchObject({ retryAfterMs: 30_000 });
});

describe("a request of a long task that came after too many others", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  test("is sent again once the wait is over, and not before", async () => {
    const send = vi.fn<() => Promise<string>>().mockRejectedValueOnce(refusal(30_000)).mockResolvedValue("answer");
    const answer = sendWithinRateLimit(send);

    await vi.advanceTimersByTimeAsync(29_999);
    expect(send).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);

    await expect(answer).resolves.toBe("answer");
    expect(send).toHaveBeenCalledTimes(2);
  });

  test("fails when the server keeps refusing it", async () => {
    const send = vi.fn<() => Promise<string>>().mockRejectedValue(refusal(1000));
    const failure = expect(sendWithinRateLimit(send)).rejects.toEqual(refusal(1000));

    await vi.runAllTimersAsync();

    await failure;
    expect(send).toHaveBeenCalledTimes(1 + MAX_RATE_LIMIT_RETRIES);
  });

  test("fails at once when the server refuses it for another reason, even with a wait", async () => {
    const send = vi.fn<() => Promise<string>>().mockRejectedValue(new ApiError({ kind: "unreachable" }, 1000));

    await expect(sendWithinRateLimit(send)).rejects.toBeInstanceOf(ApiError);
    expect(send).toHaveBeenCalledTimes(1);
  });

  test("fails at once when the wait is too long", async () => {
    const send = vi.fn<() => Promise<string>>().mockRejectedValue(refusal(MAX_RATE_LIMIT_WAIT_MS + 1000));

    await expect(sendWithinRateLimit(send)).rejects.toBeInstanceOf(ApiError);
    expect(send).toHaveBeenCalledTimes(1);
  });
});
