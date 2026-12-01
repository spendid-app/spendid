import { computeSettlementPlan } from "@spendid/core";
import type { Executor } from "../db/schema";
import type { Balances } from "../models/balances";
import type { MemberGroup } from "../models/memberships";
import { readParticipantBalances } from "../repositories/balances";
import { compareByParticipant } from "../utils/participant-ids";

/**
 * Reads the balances of a group, aggregated in SQL, and the settlement plan that `core` computes from them.
 *
 * Deleted expenses are left out. Balances and transfer amounts can exceed 2^53, so they are decimal strings, never
 * JSON numbers.
 *
 * @param group - Group whose balances are read; the caller checked that the account is a member.
 * @returns The currency of the group, one balance per participant of a live expense, in the order of the identifiers,
 *   and the transfers of the settlement plan.
 */
export async function readGroupBalances(executor: Executor, group: MemberGroup): Promise<Balances> {
  const balances = (await readParticipantBalances(executor, group.id)).toSorted(compareByParticipant);
  const transfers = computeSettlementPlan(balances);

  return {
    currencyCode: group.currency,
    balances: balances.map((balance) => ({
      participantId: balance.participantId,
      balanceMinor: balance.amount.toString(),
    })),
    transfers: transfers.map((transfer) => ({
      from: transfer.from,
      to: transfer.to,
      amountMinor: transfer.amount.toString(),
    })),
  };
}
