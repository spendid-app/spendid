import { BALANCE_ERROR_CODES } from "@spendid/core";
import type { Transaction } from "kysely";
import type { Database } from "../db/schema";
import { readExpenseTotals } from "../repositories/expense-reads";
import { CoreRuleRejection, MutationRejection } from "../utils/errors";

/** Part of an expense whose amounts must sum to the amount of the expense. */
export type ExpensePartName = "payers" | "shares";

/** Rule of `core` that a part of an expense breaks when its sum differs from the amount. */
const SUM_RULES: Readonly<Record<ExpensePartName, string>> = {
  payers: BALANCE_ERROR_CODES.payersSumMismatch,
  shares: BALANCE_ERROR_CODES.sharesSumMismatch,
};

/**
 * Raised when the payers or the shares of an expense do not sum to its amount.
 *
 * It rejects the mutation alone, with `invalid_mutation` and the code of the same rule of `core` as its detail.
 */
export class ExpenseSumMismatchError extends CoreRuleRejection {
  /** First part found whose sum differs from the amount. */
  readonly part: ExpensePartName;

  /**
   * Names the part whose sum differs but neither amount, so that the message can be logged.
   *
   * @param expenseId - Expense whose sums differ.
   * @param part - Part whose sum differs.
   */
  constructor(expenseId: string, part: ExpensePartName) {
    super(SUM_RULES[part]);
    this.message = `The ${part} of the expense ${expenseId} do not sum to its amount.`;
    this.name = "ExpenseSumMismatchError";
    this.part = part;
  }
}

/**
 * Checks that the payers of an expense and its shares each sum to its amount, as it stands in the transaction.
 *
 * A mutation calls it last, inside its savepoint: when it throws, rolling back to the savepoint undoes that mutation
 * alone and leaves the transaction usable for the next ones, and the batch rejects that mutation.
 *
 * @param trx - Transaction of the mutation.
 * @param expenseId - Expense the mutation wrote.
 * @throws {ExpenseSumMismatchError} The payers or the shares do not sum to the amount.
 * @throws {Error} The group has no such expense.
 */
export async function checkExpenseSums(trx: Transaction<Database>, groupId: string, expenseId: string): Promise<void> {
  const totals = await readExpenseTotals(trx, groupId, expenseId);

  if (totals === undefined) {
    throw new Error(`The expense ${expenseId} of the group ${groupId} does not exist.`);
  }

  if (totals.paid !== totals.amount) {
    throw new ExpenseSumMismatchError(expenseId, "payers");
  }

  if (totals.owed !== totals.amount) {
    throw new ExpenseSumMismatchError(expenseId, "shares");
  }
}

/**
 * Checks that an expense was entered in the currency of its group.
 *
 * An expense entered offline before a change of the currency carries the old one: storing its amounts in the new
 * currency would change their value.
 *
 * @param groupCurrency - ISO 4217 code of the currency of the group.
 * @param expenseCurrency - `currencyCode` of the expense input.
 * @throws {MutationRejection} `currency_mismatch` when the two currencies differ.
 */
export function assertExpenseCurrency(groupCurrency: string, expenseCurrency: string): void {
  if (expenseCurrency !== groupCurrency) {
    throw new MutationRejection(
      "currency_mismatch",
      `The expense is in ${expenseCurrency} while its group is in ${groupCurrency}.`,
    );
  }
}
