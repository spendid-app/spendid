import type { Expense } from "@spendid/client";
import {
  computeBalances,
  computeSettlementPlan,
  fromMinorUnits,
  type ExpenseEntry,
  type ParticipantBalance,
  type Transfer,
} from "@spendid/core";
import { isReimbursement } from "./expenseList";
import type { LocalGroupView } from "./sync/projection";

/** What the participants of a group owe each other. */
export interface GroupBalances {
  /** One balance per participant, largest first: the active ones, and an archived one that is not settled. */
  readonly balances: readonly ParticipantBalance[];
  /** The transfers that settle every balance. */
  readonly transfers: readonly Transfer[];
}

function entryOf(expense: Expense, currency: string): ExpenseEntry {
  return {
    type: isReimbursement(expense) ? "reimbursement" : "expense",
    total: fromMinorUnits(expense.amountMinor, currency),
    payers: expense.payers.map(({ participantId, amountMinor }) => ({
      participantId,
      amount: fromMinorUnits(amountMinor, currency),
    })),
    shares: expense.shares.map(({ participantId, shareMinor }) => ({
      participantId,
      share: fromMinorUnits(shareMinor, currency),
    })),
  };
}

function largestFirst(first: ParticipantBalance, second: ParticipantBalance): number {
  if (first.amount === second.amount) {
    return 0;
  }

  return first.amount < second.amount ? 1 : -1;
}

/**
 * Computes the balances of a group and its settlement plan from the local copy.
 *
 * @param view - The group, with its expenses.
 */
export function groupBalancesOf(view: Pick<LocalGroupView, "group" | "participants" | "expenses">): GroupBalances {
  const { group, participants, expenses } = view;
  const computed = computeBalances(
    expenses.map((expense) => entryOf(expense, group.currencyCode)),
    group.currencyCode,
  );
  const amounts = new Map(computed.map(({ participantId, amount }) => [participantId, amount]));
  const balances = participants
    .map(({ id, archived }) => ({ participantId: id, amount: amounts.get(id) ?? 0n, archived }))
    .filter(({ amount, archived }) => !archived || amount !== 0n)
    .map(({ participantId, amount }) => ({ participantId, amount }))
    .toSorted(largestFirst);

  return { balances, transfers: computeSettlementPlan(computed) };
}
