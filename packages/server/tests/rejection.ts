/**
 * Waits for a promise that must reject and gives back its reason.
 *
 * The typings of `expect(...).rejects.toThrow()` return `void` although it returns a promise at run time, so awaiting
 * it is flagged and not awaiting it lets the test end before the check.
 *
 * @param promise - The promise expected to reject.
 * @returns The reason of the rejection.
 * @throws {Error} If the promise resolves.
 */
export async function rejectionOf(promise: Promise<unknown>): Promise<unknown> {
  let reason: unknown;

  try {
    await promise;
  } catch (error) {
    reason = error;

    return reason;
  }

  throw new Error("The promise resolved but was expected to reject.");
}
