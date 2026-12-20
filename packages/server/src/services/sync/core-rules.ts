import { BalanceError, MoneyError, SplitError } from "@spendid/core";
import { CoreRuleRejection } from "../../utils/errors";

type CoreRuleError = BalanceError | MoneyError | SplitError;

function isCoreRuleError(error: unknown): error is CoreRuleError {
  return error instanceof MoneyError || error instanceof SplitError || error instanceof BalanceError;
}

/**
 * Runs a computation of `core` on the inputs of a mutation, and turns the error of a broken rule into a rejection.
 *
 * The message of the error of `core` is dropped: it may hold amounts, which stay out of the logs.
 *
 * @param compute - Computation of `core`, on inputs that already passed the rules of the server.
 * @returns What the computation returns.
 * @throws {CoreRuleRejection} `invalid_mutation` with the code of the rule, when a money, split or balance rule fails.
 */
export function rejectCoreRuleErrors<Result>(compute: () => Result): Result {
  try {
    return compute();
  } catch (error) {
    if (isCoreRuleError(error)) {
      throw new CoreRuleRejection(error.code);
    }

    throw error;
  }
}
