import { describe, expect, test } from "bun:test";
import { rejectionOf } from "../support/rejection";
import { waitUntil, withinDeadline } from "../support/waiting";

/** Deadline of the waits that are meant to fail. */
const SHORT_DEADLINE_MS = 30;

describe("waitUntil", () => {
  test("looks again until the condition holds", async () => {
    let looks = 0;

    await waitUntil(() => ++looks === 3);

    expect(looks).toBe(3);
  });

  test("rejects once the deadline is over", async () => {
    const error = await rejectionOf(waitUntil(() => false, SHORT_DEADLINE_MS));

    expect(String(error)).toContain("The condition did not hold within 30 ms.");
  });
});

describe("withinDeadline", () => {
  test("answers what the promise resolves to", async () => {
    expect(await withinDeadline(Promise.resolve("done"), SHORT_DEADLINE_MS, "Too late.")).toBe("done");
  });

  test("rejects with its message when the promise stays pending", async () => {
    const { promise } = Promise.withResolvers<void>();
    const error = await rejectionOf(withinDeadline(promise, SHORT_DEADLINE_MS, "Too late."));

    expect(String(error)).toContain("Too late.");
  });
});
