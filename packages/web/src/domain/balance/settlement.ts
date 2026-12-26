import type { Expense } from "@spendid/client";
import {
  BalanceError,
  computeBalances,
  computeSettlementPlan,
  fromMinorUnits,
  MoneyError,
  SplitError,
  type ExpenseEntry,
  type ParticipantBalance,
  type Transfer,
} from "@spendid/core";
import { EXPENSE_TYPES, MAX_AMOUNT_MINOR, type ExpenseType } from "@spendid/shared";
import type { LocalGroupView } from "../../sync/projection";

/** The balance of a participant, as the Balance tab lists it. */
interface BalanceLine {
  readonly participantId: string;
  /** The name of the participant, `undefined` for one that expenses name but the group no longer lists. */
  readonly name: string | undefined;
  /** Paid minus owed, in minor units of the group currency: positive when the participant is owed money. */
  readonly amount: bigint;
}

/** What the Balance tab shows of a group: the balance of each participant and the transfers that settle them. */
export interface GroupSettlement {
  /** The balances to list, largest first: of live participants, and of archived or unlisted ones not yet settled. */
  readonly balances: readonly BalanceLine[];
  /** The settlement plan, in the order `core` gives it. */
  readonly transfers: readonly Transfer[];
}

function isKnownType(type: string): type is ExpenseType {
  return EXPENSE_TYPES.some((known) => known === type);
}

/** An expense as `core` reads it, or `undefined` for a type that a later server sent and this version does not know. */
function entryOf(expense: Expense, currency: string): ExpenseEntry | undefined {
  const { type } = expense;

  if (!isKnownType(type)) {
    return undefined;
  }

  return {
    type,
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

function byBalance(a: BalanceLine, b: BalanceLine): number {
  if (a.amount === b.amount) {
    return (a.name ?? "").localeCompare(b.name ?? "");
  }

  return a.amount > b.amount ? -1 : 1;
}

function isCoreError(error: unknown): boolean {
  return error instanceof BalanceError || error instanceof SplitError || error instanceof MoneyError;
}

/** The balances of the expenses of a group, or `undefined` when one of them breaks a rule of `core`. */
function computedBalancesOf(view: LocalGroupView): readonly ParticipantBalance[] | undefined {
  const currency = view.group.currencyCode;
  const entries = view.expenses.map((expense) => entryOf(expense, currency)).filter((entry) => entry !== undefined);

  try {
    return computeBalances(entries, currency);
  } catch (error) {
    if (isCoreError(error)) {
      return undefined;
    }

    throw error;
  }
}

/**
 * Computes the balances of a group and its settlement plan with `core`, from what the group shows.
 *
 * The server is authoritative for balances: these are the estimates of the local copy, the outbox replayed on it, so a
 * reimbursement the user records shows at once.
 *
 * @param view - The group, as its local copy shows it.
 * @returns The settlement, or `undefined` when an expense of the copy breaks a rule of `core`, as one that a later
 * version wrote may.
 */
export function settlementOf(view: LocalGroupView): GroupSettlement | undefined {
  const computed = computedBalancesOf(view);

  if (computed === undefined) {
    return undefined;
  }

  const amountOf = new Map(computed.map(({ participantId, amount }) => [participantId, amount]));
  const listed = view.participants
    .map(({ id, name, archived }) => ({ participantId: id, name, archived, amount: amountOf.get(id) ?? 0n }))
    .filter(({ archived, amount }) => !archived || amount !== 0n)
    .map(({ participantId, name, amount }): BalanceLine => ({ participantId, name, amount }));
  const known = new Set(view.participants.map(({ id }) => id));
  const unlisted = computed
    .filter(({ participantId, amount }) => !known.has(participantId) && amount !== 0n)
    .map(({ participantId, amount }): BalanceLine => ({ participantId, name: undefined, amount }));

  return { balances: [...listed, ...unlisted].toSorted(byBalance), transfers: computeSettlementPlan(computed) };
}

/** The most a reimbursement of a transfer can be: the transfer, within what one expense may hold. */
export function largestReimbursement(transfer: Transfer): bigint {
  const cap = BigInt(MAX_AMOUNT_MINOR);

  return transfer.amount < cap ? transfer.amount : cap;
}

/**
 * What a reimbursement from one participant to another settles at present, in minor units of the group currency.
 *
 * @returns The amount, or `undefined` when the current settlement plan holds no such transfer.
 */
export function reimbursementAmountOf(view: LocalGroupView, from: string, to: string): number | undefined {
  const transfer = settlementOf(view)?.transfers.find((candidate) => candidate.from === from && candidate.to === to);

  return transfer === undefined ? undefined : Number(largestReimbursement(transfer));
}
