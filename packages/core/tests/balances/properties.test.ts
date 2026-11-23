import { describe, expect, test } from "bun:test";
import * as fc from "fast-check";

import { MAX_AMOUNT_MINOR } from "@spendid/shared";
import {
  computeBalances,
  computeSettlementPlan,
  type ExpenseEntry,
  fromMinorUnits,
  type ParticipantBalance,
  type Transfer,
} from "../../src/index";

/** A group: its participants and its expenses, all in EUR. */
type Group = {
  readonly ids: readonly string[];
  readonly expenses: readonly ExpenseEntry[];
};

/** A participant who still has money to pay or to receive while a plan is replayed. */
type Remaining = {
  readonly participantId: string;
  readonly amount: bigint;
};

const CURRENCY = "EUR";

/** Number of runs of the properties over a group of 9,000 to 10,000 repeated expenses, slower than the others. */
const LARGE_GROUP_RUNS = 20;

const total = fc.oneof(
  fc.integer({
    min: 1,
    max: 1000,
  }),
  fc.integer({
    min: 1,
    max: MAX_AMOUNT_MINOR,
  }),
  fc.integer({
    min: MAX_AMOUNT_MINOR - 1000,
    max: MAX_AMOUNT_MINOR,
  }),
);

/** Distinct identifiers; some share a long prefix so that ties are decided late in the string. */
const ids = fc.uniqueArray(
  fc.oneof(
    fc.uuid(),
    fc
      .integer({
        min: 0,
        max: 0xff,
      })
      .map((suffix) => `0193a8c2-5e10-7cc1-9a3e-4f2b8d6e1a${suffix.toString(16).padStart(2, "0")}`),
  ),
  {
    minLength: 2,
    maxLength: 12,
  },
);

/** Splits `sum` into `count` integers, all positive or, if `allowZero`, zero or positive. */
function partition(sum: number, count: number, allowZero: boolean): fc.Arbitrary<number[]> {
  if (count === 1) {
    return fc.constant([sum]);
  }

  const cut = fc.integer({
    min: allowZero ? 0 : 1,
    max: allowZero ? sum : sum - 1,
  });
  const cuts = allowZero
    ? fc.array(cut, {
        minLength: count - 1,
        maxLength: count - 1,
      })
    : fc.uniqueArray(cut, {
        minLength: count - 1,
        maxLength: count - 1,
      });

  return cuts.map((points) => {
    const sorted = points.toSorted((a, b) => a - b);
    const bounds = [0, ...sorted, sum];

    return sorted.concat(sum).map((point, index) => point - (bounds[index] ?? 0));
  });
}

function participantsOf(group: readonly string[], maxCount: number): fc.Arbitrary<string[]> {
  return fc.shuffledSubarray([...group], {
    minLength: 1,
    maxLength: Math.min(group.length, maxCount),
  });
}

function regularExpense(group: readonly string[]): fc.Arbitrary<ExpenseEntry> {
  return total.chain((amount) =>
    fc.tuple(participantsOf(group, amount), participantsOf(group, group.length)).chain(([paying, owing]) =>
      fc.tuple(partition(amount, paying.length, false), partition(amount, owing.length, true)).map(([paid, owed]) => ({
        type: "expense" as const,
        total: fromMinorUnits(amount, CURRENCY),
        payers: paying.map((participantId, index) => ({
          participantId,
          amount: fromMinorUnits(paid[index] ?? 0, CURRENCY),
        })),
        shares: owing.map((participantId, index) => ({
          participantId,
          share: fromMinorUnits(owed[index] ?? 0, CURRENCY),
        })),
      })),
    ),
  );
}

function reimbursement(group: readonly string[]): fc.Arbitrary<ExpenseEntry> {
  return fc
    .tuple(
      fc.shuffledSubarray([...group], {
        minLength: 2,
        maxLength: 2,
      }),
      total,
    )
    .map(([[payer = "", payee = ""], amount]) => ({
      type: "reimbursement" as const,
      total: fromMinorUnits(amount, CURRENCY),
      payers: [
        {
          participantId: payer,
          amount: fromMinorUnits(amount, CURRENCY),
        },
      ],
      shares: [
        {
          participantId: payee,
          share: fromMinorUnits(amount, CURRENCY),
        },
      ],
    }));
}

const group: fc.Arbitrary<Group> = ids.chain((participants) =>
  fc
    .array(
      fc.oneof(
        {
          arbitrary: regularExpense(participants),
          weight: 4,
        },
        {
          arbitrary: reimbursement(participants),
          weight: 1,
        },
      ),
      { maxLength: 25 },
    )
    .map((expenses) => ({
      ids: participants,
      expenses,
    })),
);

/**
 * A group with one more expense repeated 9,100 to 10,000 times, so that two balances go beyond 2^53.
 *
 * The repeated expense is nearly 10^12 minor units, paid by one participant for another.
 */
const largeGroup: fc.Arbitrary<Group> = group.chain((base) =>
  fc
    .tuple(
      fc.shuffledSubarray([...base.ids], {
        minLength: 2,
        maxLength: 2,
      }),
      fc.integer({
        min: MAX_AMOUNT_MINOR - 1000,
        max: MAX_AMOUNT_MINOR,
      }),
      fc.integer({
        min: 9100,
        max: 10_000,
      }),
    )
    .map(([[payer = "", debtor = ""], amount, count]) => {
      const repeated: ExpenseEntry = {
        type: "expense",
        total: fromMinorUnits(amount, CURRENCY),
        payers: [
          {
            participantId: payer,
            amount: fromMinorUnits(amount, CURRENCY),
          },
        ],
        shares: [
          {
            participantId: debtor,
            share: fromMinorUnits(amount, CURRENCY),
          },
        ],
      };

      return {
        ids: base.ids,
        expenses: [...Array.from({ length: count }, () => repeated), ...base.expenses],
      };
    }),
);

/** Balances summing to zero, given directly, with many equal amounts and amounts beyond 2^53. */
const balanceList: fc.Arbitrary<ParticipantBalance[]> = ids.chain((participants) =>
  fc
    .array(
      fc.oneof(
        fc.constantFrom(-300n, -100n, 0n, 100n, 300n),
        fc.bigInt({
          min: -(10n ** 17n),
          max: 10n ** 17n,
        }),
      ),
      {
        minLength: participants.length - 1,
        maxLength: participants.length - 1,
      },
    )
    .map((amounts) => {
      const last = -amounts.reduce((sum, amount) => sum + amount, 0n);

      return participants.map((participantId, index) => ({
        participantId,
        amount: amounts[index] ?? last,
      }));
    }),
);

/** A settled group: every participant has a zero balance. */
const settledList: fc.Arbitrary<ParticipantBalance[]> = ids.map((participants) =>
  participants.map((participantId) => ({
    participantId,
    amount: 0n,
  })),
);

function permutation<T>(items: readonly T[]): fc.Arbitrary<T[]> {
  return fc.shuffledSubarray([...items], {
    minLength: items.length,
    maxLength: items.length,
  });
}

/** The same group with its expenses, and the payers and shares of each, in another order. */
function shuffled(base: Group): fc.Arbitrary<Group> {
  return fc
    .tuple(
      ...base.expenses.map((entry) =>
        fc.tuple(permutation(entry.payers), permutation(entry.shares)).map(([payers, shares]) => ({
          type: entry.type,
          total: entry.total,
          payers,
          shares,
        })),
      ),
    )
    .chain((expenses) => permutation(expenses))
    .map((expenses) => ({
      ids: base.ids,
      expenses,
    }));
}

function balancesOf(base: Group): readonly ParticipantBalance[] {
  return computeBalances(base.expenses, CURRENCY);
}

function sumOf(balances: readonly ParticipantBalance[]): bigint {
  return balances.reduce((sum, { amount }) => sum + amount, 0n);
}

function nonZeroCount(balances: readonly ParticipantBalance[]): number {
  return balances.filter(({ amount }) => amount !== 0n).length;
}

/** Applies transfers to balances: the debtor's balance goes up, the creditor's goes down. */
function settle(balances: readonly ParticipantBalance[], transfers: readonly Transfer[]): Map<string, bigint> {
  const left = new Map(balances.map(({ participantId, amount }) => [participantId, amount]));

  for (const { from, to, amount } of transfers) {
    left.set(from, (left.get(from) ?? 0n) + amount);
    left.set(to, (left.get(to) ?? 0n) - amount);
  }

  return left;
}

/** Paid minus owed per participant, recomputed here from the expenses without the module. */
function paidMinusOwed(expenses: readonly ExpenseEntry[]): Map<string, bigint> {
  const expected = new Map<string, bigint>();

  for (const { payers, shares } of expenses) {
    for (const { participantId, amount } of payers) {
      expected.set(participantId, (expected.get(participantId) ?? 0n) + BigInt(amount.amount));
    }

    for (const { participantId, share } of shares) {
      expected.set(participantId, (expected.get(participantId) ?? 0n) - BigInt(share.amount));
    }
  }

  return expected;
}

/** The first of `parties` by the greedy order: largest amount, then smallest identifier. */
function expectedFirst(parties: readonly Remaining[]): Remaining | undefined {
  return parties.toSorted((a, b) => {
    if (a.amount !== b.amount) {
      return a.amount > b.amount ? -1 : 1;
    }

    return a.participantId < b.participantId ? -1 : 1;
  })[0];
}

describe("balance properties", () => {
  test("the balances sum to zero", () => {
    fc.assert(
      fc.property(group, (base) => {
        expect(sumOf(balancesOf(base))).toBe(0n);
      }),
    );
    fc.assert(
      fc.property(largeGroup, (base) => {
        const balances = balancesOf(base);

        expect(balances.some(({ amount }) => amount > BigInt(Number.MAX_SAFE_INTEGER))).toBe(true);
        expect(sumOf(balances)).toBe(0n);
      }),
      { numRuns: LARGE_GROUP_RUNS },
    );
  });

  test("each balance is what the participant paid minus what they owe", () => {
    fc.assert(
      fc.property(fc.oneof(group, largeGroup), (base) => {
        const balances = balancesOf(base);

        expect(new Map(balances.map(({ participantId, amount }) => [participantId, amount]))).toEqual(
          paidMinusOwed(base.expenses),
        );
      }),
      { numRuns: LARGE_GROUP_RUNS * 2 },
    );
  });

  test("the result is the same whatever the order of the expenses, payers and shares", () => {
    fc.assert(
      fc.property(
        group.chain((base) => shuffled(base).map((other) => [base, other] as const)),
        ([base, other]) => {
          const balances = balancesOf(base);

          expect(balancesOf(other)).toEqual(balances);
          expect(computeSettlementPlan(balancesOf(other))).toEqual(computeSettlementPlan(balances));
        },
      ),
    );
  });
});

describe("settlement properties", () => {
  /** Balances from random expenses, given directly, or all zero. */
  const anyBalances = fc.oneof(
    {
      arbitrary: group.map(balancesOf),
      weight: 3,
    },
    {
      arbitrary: balanceList,
      weight: 3,
    },
    {
      arbitrary: settledList,
      weight: 1,
    },
  );

  test("applying the plan sets every balance to zero", () => {
    fc.assert(
      fc.property(anyBalances, (balances) => {
        const left = settle(balances, computeSettlementPlan(balances));

        expect([...left.values()].every((amount) => amount === 0n)).toBe(true);
      }),
    );
  });

  test("the plan has at most n - 1 transfers for n non-zero balances", () => {
    fc.assert(
      fc.property(anyBalances, (balances) => {
        expect(computeSettlementPlan(balances).length).toBeLessThanOrEqual(Math.max(nonZeroCount(balances) - 1, 0));
      }),
    );
  });

  test("every transfer goes from a debtor to a creditor, for a positive amount", () => {
    fc.assert(
      fc.property(anyBalances, (balances) => {
        const start = new Map(balances.map(({ participantId, amount }) => [participantId, amount]));

        for (const { from, to, amount } of computeSettlementPlan(balances)) {
          expect(from).not.toBe(to);
          expect(amount > 0n).toBe(true);
          expect((start.get(from) ?? 0n) < 0n).toBe(true);
          expect((start.get(to) ?? 0n) > 0n).toBe(true);
        }
      }),
    );
  });

  test("the plan is the same whatever the order of the balances", () => {
    fc.assert(
      fc.property(
        balanceList.chain((balances) => permutation(balances).map((other) => [balances, other] as const)),
        ([balances, other]) => {
          expect(computeSettlementPlan(other)).toEqual(computeSettlementPlan(balances));
        },
      ),
    );
  });

  test("identical inputs give identical plans", () => {
    fc.assert(
      fc.property(anyBalances, (balances) => {
        expect(computeSettlementPlan(balances.map((entry) => ({ ...entry })))).toEqual(computeSettlementPlan(balances));
      }),
    );
  });

  test("each transfer pairs the largest creditor and debtor left, ties to the smallest identifier", () => {
    fc.assert(
      fc.property(anyBalances, (balances) => {
        let left = settle(balances, []);

        for (const { from, to, amount } of computeSettlementPlan(balances)) {
          const entries = [...left].map(([participantId, value]) => ({
            participantId,
            amount: value,
          }));
          const creditor = expectedFirst(entries.filter((entry) => entry.amount > 0n));
          const debtor = expectedFirst(
            entries
              .filter((entry) => entry.amount < 0n)
              .map((entry) => ({
                participantId: entry.participantId,
                amount: -entry.amount,
              })),
          );

          expect(to).toBe(creditor?.participantId ?? "");
          expect(from).toBe(debtor?.participantId ?? "");
          expect(amount).toBe(
            (creditor?.amount ?? 0n) < (debtor?.amount ?? 0n) ? (creditor?.amount ?? 0n) : (debtor?.amount ?? 0n),
          );

          left = settle(entries, [
            {
              from,
              to,
              amount,
            },
          ]);
        }
      }),
    );
  });

  test("the transfer amounts never increase", () => {
    fc.assert(
      fc.property(anyBalances, (balances) => {
        const amounts = computeSettlementPlan(balances).map(({ amount }) => amount);

        amounts.slice(1).forEach((amount, index) => {
          expect(amount <= (amounts[index] ?? 0n)).toBe(true);
        });
      }),
    );
  });
});
