import { createLogger } from "./logger";
import { mapInSequence } from "./sequence";

const log = createLogger("jobs");

/** What running a task on each item settled: the results of those that resolved, the reasons of those that rejected. */
export type Settled<Result> = {
  readonly results: readonly Result[];
  readonly errors: readonly unknown[];
};

/**
 * Runs a task on each item, one after the other: one that rejects is logged and does not keep the others from running.
 *
 * @param items - Items to run the task on.
 * @param task - Task run on one item, which commits on its own.
 * @param failureMessage - Full sentence logged with the reason when the task rejects for an item.
 * @param signal - Checked before each item: once aborted, no other item runs.
 * @returns The results and the reasons, each in the order of the items.
 * @throws The reason of the signal, once it is aborted.
 */
export async function settleEach<Item, Result>(
  items: readonly Item[],
  task: (item: Item) => Promise<Result>,
  failureMessage: (item: Item) => string,
  signal?: AbortSignal,
): Promise<Settled<Result>> {
  const outcomes = await mapInSequence(items, async (item) => {
    signal?.throwIfAborted();

    const [outcome] = await Promise.allSettled([task(item)]);

    if (outcome.status === "rejected") {
      log.error(failureMessage(item), outcome.reason);
    }

    return outcome;
  });

  return {
    results: outcomes.flatMap((outcome) => (outcome.status === "fulfilled" ? [outcome.value] : [])),
    errors: outcomes.flatMap((outcome): unknown[] => (outcome.status === "rejected" ? [outcome.reason] : [])),
  };
}

/**
 * Fails with every reason at once, so that a job that went on past its failures still ends as failed.
 *
 * @param errors - Reasons collected by {@link settleEach}.
 * @param message - Full sentence describing the failure, given the number of reasons.
 * @throws {AggregateError} When there is at least one reason.
 */
export function throwIfAny(errors: readonly unknown[], message: (count: number) => string): void {
  if (errors.length > 0) {
    throw new AggregateError(errors, message(errors.length));
  }
}
