import { MoneyError, type MoneyErrorCode } from "../../src/index";

/** Runs the operation and returns the money error it throws, failing if it throws anything else or nothing. */
export function moneyErrorOf(operation: () => unknown): MoneyError {
  try {
    operation();
  } catch (error) {
    if (error instanceof MoneyError) {
      return error;
    }

    throw error;
  }

  throw new Error("The operation did not throw.");
}

/** Runs the operation and returns the code of the money error it throws, or `undefined` if it throws none. */
export function moneyErrorCodeOf(operation: () => unknown): MoneyErrorCode | undefined {
  try {
    operation();
  } catch (error) {
    return error instanceof MoneyError ? error.code : undefined;
  }

  return undefined;
}
