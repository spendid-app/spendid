import { compareOrdered } from "../compare";
import { compareParticipantIds, readParticipantId } from "../splits/participants";
import { BalancesSumNotZeroError, DuplicateBalanceError } from "./errors";
import type { ParticipantBalance, Transfer } from "./types";

/** A participant with a balance still to settle while the settlement plan is built. */
interface Party {
  readonly participantId: string;
  /** Minor units still to settle: positive for a creditor, negative for a debtor, never zero while the party is listed. */
  balance: bigint;
}

/**
 * Orders two parties for the creditor side: larger balance first, then smaller identifier first.
 *
 * Identifiers are distinct, so this is a total order and the choice never depends on the input order.
 */
function compareCreditors(a: Party, b: Party): number {
  return compareOrdered(b.balance, a.balance) || compareParticipantIds(a.participantId, b.participantId);
}

/**
 * Orders two parties for the debtor side: smaller balance (the largest debt) first, then smaller identifier first.
 *
 * Identifiers are distinct, so this is a total order and the choice never depends on the input order.
 */
function compareDebtors(a: Party, b: Party): number {
  return compareOrdered(a.balance, b.balance) || compareParticipantIds(a.participantId, b.participantId);
}

/** Returns the party that comes first according to `compare`, among a non-empty list. */
function pickFirst(parties: readonly Party[], compare: (a: Party, b: Party) => number): Party {
  // Stryker disable next-line EqualityOperator: the identifiers are distinct, so two parties never compare as equal.
  return parties.reduce((first, party) => (compare(party, first) < 0 ? party : first));
}

/** Takes a party out of the list once its balance is settled. */
function removeIfSettled(parties: Party[], party: Party): void {
  if (party.balance === 0n) {
    parties.splice(parties.indexOf(party), 1);
  }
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
 * 4. Repeat from step 2 until nobody is left. The balances sum to zero, so creditors and debtors run out together.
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

  const parties: Party[] = balances
    .filter(({ amount }) => amount !== 0n)
    .map(({ participantId, amount }) => ({
      participantId,
      balance: amount,
    }));
  const transfers: Transfer[] = [];

  while (parties.length > 0) {
    const creditor = pickFirst(parties, compareCreditors);
    const debtor = pickFirst(parties, compareDebtors);
    const owed = -debtor.balance;
    // Stryker disable next-line EqualityOperator: when both amounts are equal, either one is the amount.
    const amount = creditor.balance < owed ? creditor.balance : owed;

    transfers.push(
      Object.freeze({
        from: debtor.participantId,
        to: creditor.participantId,
        amount,
      }),
    );
    creditor.balance -= amount;
    debtor.balance += amount;
    removeIfSettled(parties, creditor);
    removeIfSettled(parties, debtor);
  }

  return Object.freeze(transfers);
}
