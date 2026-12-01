import { MutationRejection } from "../src/utils/errors";
import type { RejectedMutationCode } from "../src/utils/errors";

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

/**
 * Reads the code of a mutation rejection.
 *
 * @param reason - Reason of a rejected promise, or error thrown by a mutation.
 * @returns The code of the rejected result, or `undefined` when the reason is not a {@link MutationRejection}.
 */
export function mutationRejectionCode(reason: unknown): RejectedMutationCode | undefined {
  return reason instanceof MutationRejection ? reason.code : undefined;
}

/** Code and detail of a mutation rejection, as a rejected result carries them. */
export type RejectionOutcome = {
  readonly code: RejectedMutationCode;
  readonly detail: string | null;
};

/**
 * Reads the code and the detail of a mutation rejection.
 *
 * @param reason - Reason of a rejected promise, or error thrown by a mutation.
 * @returns The code and the detail, or `undefined` when the reason is not a {@link MutationRejection}.
 */
export function mutationRejectionOutcome(reason: unknown): RejectionOutcome | undefined {
  if (!(reason instanceof MutationRejection)) {
    return undefined;
  }

  return {
    code: reason.code,
    detail: reason.detail,
  };
}
