import { describe, expect, test } from "bun:test";

import {
  BalancesSumNotZeroError,
  computeSettlementPlan,
  DuplicateBalanceError,
  InvalidParticipantIdError,
  type ParticipantBalance,
  type Transfer,
} from "../../src/index";

const A = "0193a8c2-5e10-7cc1-9a3e-4f2b8d6e1a01";
const B = "0193a8c2-5e10-7cc1-9a3e-4f2b8d6e1a02";
const C = "0193a8c2-5e10-7cc1-9a3e-4f2b8d6e1a03";
const D = "0193a8c2-5e10-7cc1-9a3e-4f2b8d6e1a04";
const E = "0193a8c2-5e10-7cc1-9a3e-4f2b8d6e1a05";
const T9 = "0193a8c2-5e10-7cc1-9a3e-000000000009";
const TA = "0193a8c2-5e10-7cc1-9a3e-00000000000a";
const T10 = "0193a8c2-5e10-7cc1-9a3e-000000000010";

/** A transfer reduced to its debtor, creditor and minor units, for readable assertions. */
type TransferUnits = readonly [from: string, to: string, amount: bigint];

function balances(...entries: (readonly [participantId: string, amount: bigint])[]): ParticipantBalance[] {
  return entries.map(([participantId, amount]) => ({
    participantId,
    amount,
  }));
}

function units(transfers: readonly Transfer[]): TransferUnits[] {
  return transfers.map(({ from, to, amount }) => [from, to, amount]);
}

/** Applies transfers to balances and returns what is left for each participant. */
function settle(start: readonly ParticipantBalance[], transfers: readonly Transfer[]): Map<string, bigint> {
  const left = new Map(start.map(({ participantId, amount }) => [participantId, amount]));

  for (const { from, to, amount } of transfers) {
    left.set(from, (left.get(from) ?? 0n) + amount);
    left.set(to, (left.get(to) ?? 0n) - amount);
  }

  return left;
}

describe("computeSettlementPlan", () => {
  test("returns no transfer for no balance or zero balances only", () => {
    expect(computeSettlementPlan([])).toEqual([]);
    expect(computeSettlementPlan(balances([A, 0n], [B, 0n]))).toEqual([]);
  });

  test("makes the debtor pay the creditor", () => {
    expect(units(computeSettlementPlan(balances([B, -500n], [A, 500n])))).toEqual([[B, A, 500n]]);
  });

  test("leaves the participants with a zero balance out of every transfer", () => {
    expect(units(computeSettlementPlan(balances([A, 500n], [B, 0n], [C, -500n])))).toEqual([[C, A, 500n]]);
  });

  test("matches the largest creditor with the largest debtor, for the smaller of the two amounts", () => {
    const plan = computeSettlementPlan(balances([A, 300n], [B, 700n], [C, -400n], [D, -600n]));

    expect(units(plan)).toEqual([
      [D, B, 600n],
      [C, A, 300n],
      [C, B, 100n],
    ]);
  });

  test("breaks ties on the smallest identifier, on both sides", () => {
    const start = balances([T10, 600n], [TA, 600n], [T9, -100n], [C, -500n], [B, -500n], [A, -100n]);
    const expected: TransferUnits[] = [
      [B, TA, 500n],
      [C, T10, 500n],
      [T9, TA, 100n],
      [A, T10, 100n],
    ];

    expect(units(computeSettlementPlan(start))).toEqual(expected);
    expect(units(computeSettlementPlan(start.toReversed()))).toEqual(expected);
  });

  test("compares identifiers in UUID byte order: ...0009 < ...000a < ...0010", () => {
    const plan = computeSettlementPlan(balances([T10, -100n], [TA, -100n], [T9, -100n], [A, 300n]));

    expect(plan.map(({ from }) => from)).toEqual([T9, TA, T10]);
  });

  test("returns frozen transfers and leaves the balances untouched", () => {
    const start = Object.freeze(balances([A, 200n], [B, -200n]).map((entry) => Object.freeze(entry)));
    const plan = computeSettlementPlan(start);

    expect(Object.isFrozen(plan)).toBe(true);
    expect(plan.every((transfer) => Object.isFrozen(transfer))).toBe(true);
    expect(start).toEqual(balances([A, 200n], [B, -200n]));
  });

  test("stays exact beyond 2^53", () => {
    const large = 2n ** 53n + 1n;

    expect(units(computeSettlementPlan(balances([A, large], [B, -large + 2n], [C, -2n])))).toEqual([
      [B, A, large - 2n],
      [C, A, 2n],
    ]);
  });

  test("is not always the shortest plan: -6, -5, +2, +4, +5 takes 4 transfers where 3 suffice (accepted)", () => {
    const start = balances([A, 200n], [B, 400n], [C, 500n], [D, -600n], [E, -500n]);
    const greedy = computeSettlementPlan(start);
    const shortest: Transfer[] = [
      {
        from: E,
        to: C,
        amount: 500n,
      },
      {
        from: D,
        to: B,
        amount: 400n,
      },
      {
        from: D,
        to: A,
        amount: 200n,
      },
    ];

    expect(units(greedy)).toEqual([
      [D, C, 500n],
      [E, B, 400n],
      [D, A, 100n],
      [E, A, 100n],
    ]);
    expect([...settle(start, shortest).values()].every((amount) => amount === 0n)).toBe(true);
    expect(shortest.length).toBeLessThan(greedy.length);
  });
});

describe("computeSettlementPlan: errors", () => {
  test("rejects an identifier that is not in lowercase canonical form", () => {
    const upper = A.toUpperCase();

    expect(() => computeSettlementPlan(balances([upper, 100n], [B, -100n]))).toThrow(
      new InvalidParticipantIdError(upper),
    );
  });

  test("rejects a participant with two balances", () => {
    expect(() => computeSettlementPlan(balances([A, 100n], [B, -100n], [A, 0n]))).toThrow(new DuplicateBalanceError(A));
  });

  test("rejects balances that do not sum to zero", () => {
    expect(() => computeSettlementPlan(balances([A, 100n], [B, -99n]))).toThrow(new BalancesSumNotZeroError(1n));
    expect(() => computeSettlementPlan(balances([A, -1n]))).toThrow(new BalancesSumNotZeroError(-1n));
  });
});
