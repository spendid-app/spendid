import { describe, expect, test } from "bun:test";
import { rejectionOf } from "../support/rejection";
import { settleEach, throwIfAny } from "../../src/services/jobs/settle";

describe("settleEach", () => {
  test("goes on past an item that fails, and collects its reason", async () => {
    const reason = new Error("The second item fails.");
    const ran: number[] = [];

    const settled = await settleEach(
      [1, 2, 3],
      async (item) => {
        ran.push(item);

        if (item === 2) {
          throw reason;
        }

        return item * 10;
      },
      (item) => `The item ${item} could not be run.`,
    );

    expect(ran).toEqual([1, 2, 3]);
    expect(settled.results).toEqual([10, 30]);
    expect(settled.errors).toEqual([reason]);
  });

  test("stops before the next item once the signal is aborted", async () => {
    const controller = new AbortController();
    const ran: number[] = [];

    const error = await rejectionOf(
      settleEach(
        [1, 2],
        async (item) => {
          ran.push(item);
          controller.abort(new Error("Aborted."));
        },
        (item) => `The item ${item} could not be run.`,
        controller.signal,
      ),
    );

    expect(ran).toEqual([1]);
    expect(error).toBeInstanceOf(Error);
  });
});

describe("throwIfAny", () => {
  test("fails with every reason at once", () => {
    const reasons = [new Error("First."), new Error("Second.")];

    expect(() => throwIfAny(reasons, (count) => `${count} failed.`)).toThrow(new AggregateError(reasons, "2 failed."));
  });

  test("does nothing without a reason", () => {
    expect(() => throwIfAny([], (count) => `${count} failed.`)).not.toThrow();
  });
});
