import { SplitError, type SplitErrorCode } from "../../src/index";

/** Runs the operation and returns the code of the split error it throws, or `undefined` if it throws none. */
export function splitErrorCodeOf(operation: () => unknown): SplitErrorCode | undefined {
  try {
    operation();
  } catch (error) {
    return error instanceof SplitError ? error.code : undefined;
  }

  return undefined;
}
