import { computeSettlementPlan } from "@spendid/core";
import type { ParticipantBalance, Transfer } from "@spendid/core";
import type { Executor } from "../db/schema";
import { readParticipantBalances } from "../repositories/balances";
import { compareByParticipant } from "../utils/participant-ids";

/** Balances of a group and the transfers of the settlement plan that `core` computes from them. */
export type GroupSettlement = {
  /** One balance per participant of a live expense, in the order of the identifiers. */
  readonly balances: readonly ParticipantBalance[];
  readonly transfers: readonly Transfer[];
};

/**
 * Reads the current balances of a group, aggregated in SQL, and computes their settlement plan with `core`.
 *
 * @param groupId - Group whose balances are read; deleted expenses are left out.
 * @returns The balances and the transfers that settle them.
 */
export async function readGroupSettlement(executor: Executor, groupId: string): Promise<GroupSettlement> {
  const balances = (await readParticipantBalances(executor, groupId)).toSorted(compareByParticipant);

  return {
    balances,
    transfers: computeSettlementPlan(balances),
  };
}

/**
 * Tells whether the current settlement plan of a group has a transfer from one participant to another.
 *
 * @param groupId - Group of both participants.
 * @param debtorId - Participant who would pay.
 * @param creditorId - Participant who would be paid.
 */
export async function owesInSettlementPlan(
  executor: Executor,
  groupId: string,
  debtorId: string,
  creditorId: string,
): Promise<boolean> {
  const { transfers } = await readGroupSettlement(executor, groupId);

  return transfers.some((transfer) => transfer.from === debtorId && transfer.to === creditorId);
}
