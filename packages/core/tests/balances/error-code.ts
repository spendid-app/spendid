import { BalanceError } from "../../src/index";

/** Runs the operation and returns the balance error it throws, failing if it throws anything else or nothing. */
export function balanceErrorOf(operation: () => unknown): BalanceError {
  try {
    operation();
  } catch (error) {
    if (error instanceof BalanceError) {
      return error;
    }

    throw error;
  }

  throw new Error("The operation did not throw.");
}
