import { describe, expect, test } from "bun:test";
import { ConcurrencyLimit } from "../../src/utils/concurrency-limit";
import { rejectionOf } from "../support/rejection";

/** A task that runs until the test ends it. */
type HeldTask = {
  /** Settles once the task ran and was ended. */
  readonly done: Promise<string>;
  readonly started: () => boolean;
  readonly end: () => void;
};

function holdTask(limit: ConcurrencyLimit, name: string, order: string[]): HeldTask {
  const { promise: ended, resolve: end } = Promise.withResolvers<void>();
  let started = false;

  return {
    done: limit.run(async () => {
      started = true;
      order.push(name);
      await ended;

      return name;
    }),
    started: () => started,
    end: () => {
      end();
    },
  };
}

describe("ConcurrencyLimit", () => {
  test("runs at most its number of tasks at once, the others waiting", async () => {
    const limit = new ConcurrencyLimit(2);
    const order: string[] = [];
    const tasks = ["first", "second", "third"].map((name) => holdTask(limit, name, order));

    await Bun.sleep(0);

    expect(tasks.map((task) => task.started())).toEqual([true, true, false]);
    expect(limit.waiting).toBe(1);

    tasks[1]?.end();
    await tasks[1]?.done;
    await Bun.sleep(0);

    expect(tasks[2]?.started()).toBe(true);
    expect(limit.waiting).toBe(0);

    tasks[0]?.end();
    tasks[2]?.end();

    expect(await Promise.all(tasks.map(async (task) => await task.done))).toEqual(["first", "second", "third"]);
  });

  test("starts the waiting tasks in the order they were given", async () => {
    const limit = new ConcurrencyLimit(1);
    const order: string[] = [];
    const tasks = ["first", "second", "third", "fourth"].map((name) => holdTask(limit, name, order));

    await tasks.reduce(async (previous, task) => {
      await previous;
      await Bun.sleep(0);
      task.end();
      await task.done;
    }, Promise.resolve());

    expect(order).toEqual(["first", "second", "third", "fourth"]);
  });

  test("frees the place of a task that fails, and rethrows its error", async () => {
    const limit = new ConcurrencyLimit(1);
    const failure = new Error("The task failed.");
    const failing = limit.run(async () => {
      await Bun.sleep(0);
      throw failure;
    });
    const next = limit.run(async () => await Promise.resolve("next"));

    expect(await rejectionOf(failing)).toBe(failure);
    expect(await next).toBe("next");
    expect(limit.waiting).toBe(0);
  });

  test.each([0, -1, 1.5, Number.NaN])("refuses %p places", (max) => {
    expect(() => new ConcurrencyLimit(max)).toThrow(RangeError);
  });
});
