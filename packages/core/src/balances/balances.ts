import { getCurrencyExponent } from "../money/currencies";
import { compareParticipantIds } from "../splits/participants";
import type { ExpenseEntry, ParticipantBalance } from "./types";
import { readExpense } from "./validation";

function addToBalance(balances: Map<string, bigint>, participantId: string, delta: bigint): void {
  balances.set(participantId, (balances.get(participantId) ?? 0n) + delta);
}

/**
 * Computes the balance of each participant of a group: what they paid minus what they owe, over all its expenses.
 *
 * Pure and deterministic: the result depends only on the set of expenses, never on the order of `expenses` or of their
 * payers and shares. `core_dart` implements the same steps and both pass `packages/fixtures/settlement.json`.
 *
 * Validation, in this order, stopping at the first failure:
 *
 * 1. The group currency is known (`money.unknown_currency`).
 * 2. Each expense, in input order:
 *    1. Its type is `expense` or `reimbursement` (`balance.unknown_expense_type`).
 *    2. Its total is in the group currency (`money.currency_mismatch`) and from 1 to 10^12 minor
 *       units (`split.invalid_total`).
 *    3. A reimbursement has exactly one payer and exactly one share, and they are two different
 *       participants (`balance.invalid_reimbursement`).
 *    4. Each payer, in input order: its identifier is a UUID in lowercase canonical form
 *       (`split.invalid_participant_id`) not seen before among the payers of this expense
 *       (`balance.duplicate_payer`); its amount is in the group currency (`money.currency_mismatch`)
 *       and strictly positive (`balance.invalid_payer_amount`).
 *    5. The payers sum to exactly the total (`balance.payers_sum_mismatch`). An expense without
 *       payers fails here, since an empty list sums to zero.
 *    6. Each share, in input order: its identifier is a UUID in lowercase canonical form
 *       (`split.invalid_participant_id`) not seen before among the shares of this expense
 *       (`split.duplicate_participant`); its amount is in the group currency
 *       (`money.currency_mismatch`) and not negative (`split.negative_amount`).
 *    7. The shares sum to exactly the total (`balance.shares_sum_mismatch`); an expense without
 *       shares fails here too.
 *
 * Computation, in `bigint` only: the balance of a participant is the sum of their payer amounts minus the sum of their
 * share amounts, over all the expenses. A participant can be both a payer and a share of the same expense. A
 * reimbursement follows the same rule: its payer gains the amount and its payee loses it. Every expense adds its total
 * once and subtracts it once, so the balances always sum to exactly zero.
 *
 * Totals beyond 2^53 are exact: with up to 10^12 minor units per expense, a balance reaches 10^16 for 10,000 expenses.
 *
 * @param expenses - The expenses of the group, possibly empty.
 * @param currency - ISO 4217 code of the group currency.
 * @returns One frozen balance per participant that appears as a payer or a share of at least one expense, zero
 * balances included, sorted by identifier (smallest first) whatever the order of the input.
 * @throws {BalanceError} If an expense breaks a balance rule above; its `code` names the rule.
 * @throws {SplitError} If a total, an identifier or a share breaks a split rule above.
 * @throws {CurrencyMismatchError} If an amount is not in the group currency.
 * @throws {UnknownCurrencyError} If the group currency is not known.
 * @throws {InvalidAmountError} If an amount was not built by the money module and is not a safe integer.
 */
export function computeBalances(expenses: readonly ExpenseEntry[], currency: string): readonly ParticipantBalance[] {
  getCurrencyExponent(currency);

  const balances = new Map<string, bigint>();

  for (const [index, entry] of expenses.entries()) {
    const { paid, owed } = readExpense(entry, index, currency);

    for (const { participantId, units } of paid) {
      addToBalance(balances, participantId, units);
    }

    for (const { participantId, units } of owed) {
      addToBalance(balances, participantId, -units);
    }
  }

  return Object.freeze(
    [...balances]
      .toSorted(([a], [b]) => compareParticipantIds(a, b))
      .map(([participantId, amount]) =>
        Object.freeze({
          participantId,
          amount,
        }),
      ),
  );
}
