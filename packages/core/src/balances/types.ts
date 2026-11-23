import type { ExpenseType } from "@spendid/shared";

import type { Money } from "../money/money";
import type { ParticipantShare } from "../splits/types";

/** One payer of an expense: who paid, and how much of the total. */
export interface Payer {
  /** Identifier of the participant: a UUID in lowercase canonical form. */
  readonly participantId: string;
  /** Amount paid, in the currency of the group, strictly positive. */
  readonly amount: Money;
}

/**
 * An expense as the balances see it: its total, who paid it and what each participant owes.
 *
 * The shares are already computed (by `computeShares` or as stored by the server), not split inputs.
 *
 * A reimbursement is an entry of type `reimbursement` with exactly one payer, the participant who pays the money back,
 * and exactly one share, the payee who receives it, both of the whole total. For example, B paying back 5.00 EUR to A is
 * `{ type: "reimbursement", total: 5.00, payers: [{ B, 5.00 }], shares: [{ A, 5.00 }] }`: B's balance goes up by 5.00
 * and A's goes down by 5.00, as for any expense.
 */
export interface ExpenseEntry {
  /** `expense` or `reimbursement`. */
  readonly type: ExpenseType;
  /** Amount of the expense, in the currency of the group, from 1 to 10^12 minor units. */
  readonly total: Money;
  /** Who paid, each participant at most once; the amounts sum to the total. */
  readonly payers: readonly Payer[];
  /** What each participant owes, each participant at most once; the amounts sum to the total. */
  readonly shares: readonly ParticipantShare[];
}

/**
 * Balance of one participant: what they paid minus what they owe, over all the expenses of a group.
 *
 * The amount is a `bigint` of minor units of the group currency, not a `Money`: a participant can pay or owe up to
 * 10^12 minor units per expense, so a balance can reach the number of expenses times 10^12, beyond the `Money` cap and
 * beyond 2^53, where a `number` is no longer exact.
 */
export interface ParticipantBalance {
  /** Identifier of the participant: a UUID in lowercase canonical form. */
  readonly participantId: string;
  /** Paid minus owed, in minor units: positive when the participant is owed money, negative when they owe. */
  readonly amount: bigint;
}

/** One transfer of a settlement plan: `from` pays `amount` to `to`. */
export interface Transfer {
  /** The debtor who pays. */
  readonly from: string;
  /** The creditor who receives, never `from`. */
  readonly to: string;
  /** Amount paid, in minor units of the group currency, strictly positive; may exceed 2^53. */
  readonly amount: bigint;
}
