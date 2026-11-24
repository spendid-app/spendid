import { compareParticipantIds, readParticipantId } from "../splits/participants";
import { BalancesSumNotZeroError, DuplicateBalanceError } from "./errors";
import type { ParticipantBalance, Transfer } from "./types";

/** A creditor or a debtor while the settlement plan is built, with the amount still due to them or by them. */
interface Party {
  readonly participantId: string;
  /** Minor units still to receive (creditor) or to pay (debtor); zero once the party is settled. */
  remaining: bigint;
}

/**
 * Orders two parties of the same side: larger remaining amount first, then smaller identifier first.
 *
 * Identifiers are distinct, so this is a total order and the choice never depends on the input order.
 */
function compareForSettlement(a: Party, b: Party): number {
  if (a.remaining !== b.remaining) {
    return a.remaining > b.remaining ? -1 : 1;
  }

  return compareParticipantIds(a.participantId, b.participantId);
}

function pickFirst(parties: readonly Party[]): Party | undefined {
  let first: Party | undefined;

  for (const party of parties) {
    if (party.remaining > 0n && (first === undefined || compareForSettlement(party, first) < 0)) {
      first = party;
    }
  }

  return first;
}

function assertValidBalances(balances: readonly ParticipantBalance[]): void {
  const seen = new Set<string>();
  let sum = 0n;

  for (const balance of balances) {
    const participantId = readParticipantId(balance.participantId);

    if (seen.has(participantId)) {
      throw new DuplicateBalanceError(participantId);
    }

    seen.add(participantId);
    sum += balance.amount;
  }

  if (sum !== 0n) {
    throw new BalancesSumNotZeroError(sum);
  }
}

/**
 * Computes a settlement plan: transfers that bring every balance to zero, by the greedy method.
 *
 * Pure and deterministic: the result depends only on the set of balances, never on their order. `core_dart` implements
 * the same steps and both pass `packages/fixtures/settlement.json`.
 *
 * Validation, in this order, stopping at the first failure:
 *
 * 1. Each balance, in input order: its identifier is a UUID in lowercase canonical form
 *    (`split.invalid_participant_id`) not seen before (`balance.duplicate_balance`).
 * 2. The balances sum to exactly zero (`balance.sum_not_zero`).
 *
 * Computation, in `bigint` only:
 *
 * 1. Creditors are the participants with a positive balance, who are owed that amount; debtors are those with a
 *    negative balance, who owe its opposite. Participants with a zero balance take no part in any transfer.
 * 2. Pick the creditor with the largest amount still owed to them and the debtor with the largest amount still owed by
 *    them; on equal amounts, the smallest identifier, comparing the lowercase canonical strings (the byte order of the
 *    UUIDs).
 * 3. The debtor pays the creditor the smaller of their two amounts. Both amounts decrease by it, and whoever reaches
 *    zero is settled and leaves (both if the amounts were equal).
 * 4. Repeat from step 2 until no creditor is left. The balances sum to zero, so no debtor is left either.
 *
 * Each transfer settles at least one participant and the last one settles two, so there are at most n − 1 transfers
 * for n participants with a non-zero balance, and none when every balance is zero. The amounts never increase from one
 * transfer to the next.
 *
 * The greedy method does not always find the shortest plan: finding the minimum number of transfers means splitting
 * the balances into as many groups summing to zero as possible, an NP-hard problem. For balances −6, −5, +2, +4, +5,
 * the greedy plan makes 4 transfers (−6 pays 5 to +5, −5 pays 4 to +4, then −6 and −5 each pay 1 to +2) where 3
 * suffice (−5 pays +5, −6 pays 4 to +4 and 2 to +2). This is accepted: the greedy plan is simple, identical in every
 * implementation and never longer than n − 1.
 *
 * Each step scans every remaining balance, so the cost grows with the square of the number of participants. This is
 * negligible at the default limit of 100 participants per group, but an administrator can raise that limit
 * (`participantsPerGroup`): beyond a few thousand participants, replace the scans with two priority queues, one per
 * side, ordered by amount then identifier so that the transfers stay identical.
 *
 * @param balances - One balance per participant, as returned by `computeBalances` or aggregated by the server.
 * @returns The frozen transfers, in the order the steps above produce them.
 * @throws {InvalidParticipantIdError} If an identifier is not in lowercase canonical form.
 * @throws {DuplicateBalanceError} If a participant has more than one balance.
 * @throws {BalancesSumNotZeroError} If the balances do not sum to zero.
 */
export function computeSettlementPlan(balances: readonly ParticipantBalance[]): readonly Transfer[] {
  assertValidBalances(balances);

  const creditors: Party[] = balances
    .filter(({ amount }) => amount > 0n)
    .map(({ participantId, amount }) => ({
      participantId,
      remaining: amount,
    }));
  const debtors: Party[] = balances
    .filter(({ amount }) => amount < 0n)
    .map(({ participantId, amount }) => ({
      participantId,
      remaining: -amount,
    }));
  const transfers: Transfer[] = [];

  for (;;) {
    const creditor = pickFirst(creditors);
    const debtor = pickFirst(debtors);

    if (creditor === undefined || debtor === undefined) {
      break;
    }

    const amount = creditor.remaining < debtor.remaining ? creditor.remaining : debtor.remaining;

    transfers.push(
      Object.freeze({
        from: debtor.participantId,
        to: creditor.participantId,
        amount,
      }),
    );
    creditor.remaining -= amount;
    debtor.remaining -= amount;
  }

  return Object.freeze(transfers);
}
