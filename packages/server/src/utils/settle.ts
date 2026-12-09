import { createLogger } from "./logger";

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
  const results: Result[] = [];
  const errors: unknown[] = [];

  for (const item of items) {
    signal?.throwIfAborted();

    try {
      results.push(await task(item));
    } catch (reason) {
      log.error(failureMessage(item), reason);
      errors.push(reason);
    }
  }

  return { results, errors };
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
