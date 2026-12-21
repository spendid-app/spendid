import type { Expense, ExpenseInput, Participant } from "@spendid/client";
import {
  computeBalances,
  computeSettlementPlan,
  fromMinorUnits,
  type ExpenseEntry,
  type ParticipantBalance,
  type Transfer,
} from "@spendid/core";
import { EXPENSE_TITLE_LENGTH, EXPENSE_TYPES, MAX_AMOUNT_MINOR, type ExpenseType } from "@spendid/shared";
import type { LocalGroupView } from "../../sync/projection";

/** The balance of a participant, as the Balance tab lists it. */
interface BalanceLine {
  readonly participant: Participant;
  /** Paid minus owed, in minor units of the group currency: positive when the participant is owed money. */
  readonly amount: bigint;
}

/** What the Balance tab shows of a group: the balance of each participant and the transfers that settle them. */
export interface GroupSettlement {
  /** The live participants, and an archived one whose balance is not settled, largest balance first. */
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
    return a.participant.name.localeCompare(b.participant.name);
  }

  return a.amount > b.amount ? -1 : 1;
}

/**
 * Computes the balances of a group and its settlement plan with `core`, from what the group shows.
 *
 * The server is authoritative for balances: these are the estimates of the local copy, the outbox replayed on it, so a
 * reimbursement the user records shows at once.
 *
 * @param view - The group, as its local copy shows it.
 * @throws {BalanceError | SplitError | MoneyError} An expense of the copy breaks a rule of `core`.
 */
export function settlementOf(view: LocalGroupView): GroupSettlement {
  const currency = view.group.currencyCode;
  const entries = view.expenses.map((expense) => entryOf(expense, currency)).filter((entry) => entry !== undefined);
  const computed: readonly ParticipantBalance[] = computeBalances(entries, currency);
  const amountOf = new Map(computed.map(({ participantId, amount }) => [participantId, amount]));
  const balances = view.participants
    .map((participant) => ({ participant, amount: amountOf.get(participant.id) ?? 0n }))
    .filter(({ participant, amount }) => !participant.archived || amount !== 0n)
    .toSorted(byBalance);

  return { balances, transfers: computeSettlementPlan(computed) };
}

/** The most a reimbursement of a transfer can be: the transfer, within what one expense may hold. */
export function largestReimbursement(transfer: Transfer): bigint {
  const cap = BigInt(MAX_AMOUNT_MINOR);

  return transfer.amount < cap ? transfer.amount : cap;
}

/** What a reimbursement of a transfer is written with, besides its amount. */
export interface ReimbursementFields {
  readonly title: string;
  /** The day it was paid, as the API writes it. */
  readonly date: string;
  readonly currency: string;
}

/**
 * The reimbursement that settles a transfer of the settlement plan, all of it or part of it: its debtor pays its creditor.
 *
 * @param transfer - The transfer of the settlement plan.
 * @param amountMinor - What the debtor paid, at most the transfer.
 * @param fields - Its title, date and currency; a title too long is cut to what an expense may hold.
 */
export function reimbursementOf(transfer: Transfer, amountMinor: number, fields: ReimbursementFields): ExpenseInput {
  return {
    type: "reimbursement",
    title: fields.title.slice(0, EXPENSE_TITLE_LENGTH.max),
    description: null,
    date: fields.date,
    amountMinor,
    currencyCode: fields.currency,
    splitMethod: "even",
    categoryId: null,
    payers: [{ participantId: transfer.from, amountMinor }],
    shares: [{ participantId: transfer.to }],
  };
}
