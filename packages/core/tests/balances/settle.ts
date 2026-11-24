import type { ParticipantBalance, Transfer } from "../../src/index";

/** Applies transfers to balances and returns what is left for each participant: a debtor's goes up, a creditor's down. */
export function settle(balances: readonly ParticipantBalance[], transfers: readonly Transfer[]): Map<string, bigint> {
  const left = new Map(balances.map(({ participantId, amount }) => [participantId, amount]));

  for (const { from, to, amount } of transfers) {
    left.set(from, (left.get(from) ?? 0n) + amount);
    left.set(to, (left.get(to) ?? 0n) - amount);
  }

  return left;
}
