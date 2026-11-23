import { describe, expect, test } from "bun:test";
import * as fc from "fast-check";

import {
  computeShares,
  fromMinorUnits,
  MAX_AMOUNT_MINOR_UNITS,
  type Money,
  type ParticipantShare,
  type ShareInput,
} from "../../src/index";

/** A split method whose shares are rounded by largest remainder. */
type RoundedMethod = "even" | "shares" | "percentages";

/** A generated split with one integer weight per participant (1 in the `even` method). */
type WeightedSplit = {
  readonly method: RoundedMethod;
  readonly total: number;
  readonly ids: readonly string[];
  readonly weights: readonly number[];
};

/** A generated `amounts` split: amounts that sum to the total. */
type AmountsSplit = {
  readonly total: number;
  readonly ids: readonly string[];
  readonly amounts: readonly number[];
};

const BASIS_POINTS = 10_000;

const total = fc.oneof(
  fc.integer({
    min: 1,
    max: 1000,
  }),
  fc.integer({
    min: 1,
    max: MAX_AMOUNT_MINOR_UNITS,
  }),
  fc.integer({
    min: MAX_AMOUNT_MINOR_UNITS - 1000,
    max: MAX_AMOUNT_MINOR_UNITS,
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
    minLength: 1,
    maxLength: 20,
  },
);

/** Splits `sum` into `count` positive integers (or non-negative if `allowZero`). */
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

/**
 * Basis points of `count` participants (at most 20), half of the time with one dominant
 * participant so that `total × basis points` often exceeds 2^53.
 */
function basisPoints(count: number): fc.Arbitrary<number[]> {
  if (count === 1) {
    return fc.constant([BASIS_POINTS]);
  }

  const dominant = fc
    .integer({
      min: 9008,
      max: BASIS_POINTS - count + 1,
    })
    .chain((first) => partition(BASIS_POINTS - first, count - 1, false).map((rest) => [first].concat(rest)));

  return fc.oneof(partition(BASIS_POINTS, count, false), dominant);
}

const weightedSplit: fc.Arbitrary<WeightedSplit> = fc
  .tuple(fc.constantFrom<RoundedMethod>("even", "shares", "percentages"), total, ids)
  .chain(([method, amount, participants]) => {
    const count = participants.length;
    const weights =
      method === "even"
        ? fc.constant(participants.map(() => 1))
        : method === "shares"
          ? fc.oneof(
              fc.array(
                fc.integer({
                  min: 1,
                  max: 1000,
                }),
                {
                  minLength: count,
                  maxLength: count,
                },
              ),
              fc.array(
                fc.integer({
                  min: 1,
                  max: 3,
                }),
                {
                  minLength: count,
                  maxLength: count,
                },
              ),
            )
          : basisPoints(count);

    return weights.map((values) => ({
      method,
      total: amount,
      ids: participants,
      weights: values,
    }));
  });

const amountsSplit: fc.Arbitrary<AmountsSplit> = fc.tuple(total, ids).chain(([amount, participants]) =>
  partition(amount, participants.length, true).map((values) => ({
    total: amount,
    ids: participants,
    amounts: values,
  })),
);

function eur(amount: number): Money {
  return fromMinorUnits(amount, "EUR");
}

function inputsOf(split: WeightedSplit): ShareInput[] {
  return split.ids.map((participantId, index) => {
    const weight = split.weights[index] ?? 0;

    switch (split.method) {
      case "even": {
        return { participantId };
      }

      case "shares": {
        return {
          participantId,
          weight,
        };
      }

      case "percentages": {
        return {
          participantId,
          basisPoints: weight,
        };
      }
    }
  });
}

function sharesOf(split: WeightedSplit): readonly ParticipantShare[] {
  return computeShares(eur(split.total), split.method, inputsOf(split));
}

function sumOf(shares: readonly ParticipantShare[]): bigint {
  return shares.reduce((sum, { share }) => sum + BigInt(share.amount), 0n);
}

function shareById(shares: readonly ParticipantShare[]): Map<string, bigint> {
  return new Map(shares.map(({ participantId, share }) => [participantId, BigInt(share.amount)]));
}

describe("split properties", () => {
  test("the shares sum to the total (rounded methods)", () => {
    fc.assert(
      fc.property(weightedSplit, (split) => {
        expect(sumOf(sharesOf(split))).toBe(BigInt(split.total));
      }),
    );
  });

  test("the shares sum to the total (amounts)", () => {
    fc.assert(
      fc.property(amountsSplit, (split) => {
        const inputs = split.ids.map((participantId, index) => ({
          participantId,
          amount: eur(split.amounts[index] ?? 0),
        }));

        expect(sumOf(computeShares(eur(split.total), "amounts", inputs))).toBe(BigInt(split.total));
      }),
    );
  });

  test("each share is within one minor unit of the exact rational share", () => {
    fc.assert(
      fc.property(weightedSplit, (split) => {
        const weightSum = split.weights.reduce((sum, weight) => sum + BigInt(weight), 0n);
        const shares = shareById(sharesOf(split));

        split.ids.forEach((participantId, index) => {
          const exact = BigInt(split.total) * BigInt(split.weights[index] ?? 0);
          const scaled = (shares.get(participantId) ?? -1n) * weightSum;
          const gap = scaled - exact;

          expect(gap > -weightSum && gap < weightSum).toBe(true);
        });
      }),
    );
  });

  test("permuting the inputs gives the same result", () => {
    fc.assert(
      fc.property(
        weightedSplit.chain((split) =>
          fc
            .shuffledSubarray(
              split.ids.map((_, index) => index),
              {
                minLength: split.ids.length,
                maxLength: split.ids.length,
              },
            )
            .map((order) => [split, order] as const),
        ),
        ([split, order]) => {
          const permuted: WeightedSplit = {
            ...split,
            ids: order.map((index) => split.ids[index] ?? ""),
            weights: order.map((index) => split.weights[index] ?? 0),
          };

          expect(sharesOf(permuted)).toEqual(sharesOf(split));
        },
      ),
    );
  });

  test("identical inputs give identical results", () => {
    fc.assert(
      fc.property(weightedSplit, (split) => {
        expect(sharesOf(split)).toEqual(
          sharesOf({
            ...split,
            ids: [...split.ids],
          }),
        );
      }),
    );
  });

  test("returns one share per participant, sorted by identifier", () => {
    fc.assert(
      fc.property(weightedSplit, (split) => {
        const returned = sharesOf(split).map(({ participantId }) => participantId);

        expect(returned).toEqual(split.ids.toSorted());
      }),
    );
  });

  test("a larger weight never gets a smaller share", () => {
    fc.assert(
      fc.property(weightedSplit, (split) => {
        const shares = shareById(sharesOf(split));

        split.ids.forEach((first, i) => {
          split.ids.forEach((second, j) => {
            if ((split.weights[i] ?? 0) > (split.weights[j] ?? 0)) {
              expect(shares.get(first) ?? 0n).toBeGreaterThanOrEqual(shares.get(second) ?? 0n);
            }
          });
        });
      }),
    );
  });

  test("on equal weights, the smaller identifier never gets less, and at most one unit more", () => {
    fc.assert(
      fc.property(weightedSplit, (split) => {
        const shares = shareById(sharesOf(split));

        split.ids.forEach((first, i) => {
          split.ids.forEach((second, j) => {
            if (split.weights[i] === split.weights[j] && first < second) {
              const gap = (shares.get(first) ?? 0n) - (shares.get(second) ?? 0n);

              expect(gap === 0n || gap === 1n).toBe(true);
            }
          });
        });
      }),
    );
  });

  test("the extra units go to the largest remainders, then to the smallest identifiers", () => {
    fc.assert(
      fc.property(weightedSplit, (split) => {
        const weightSum = split.weights.reduce((sum, weight) => sum + BigInt(weight), 0n);
        const shares = shareById(sharesOf(split));
        const ranked = split.ids.map((participantId, index) => {
          const product = BigInt(split.total) * BigInt(split.weights[index] ?? 0);
          const extra = (shares.get(participantId) ?? -1n) - product / weightSum;

          expect(extra === 0n || extra === 1n).toBe(true);

          return {
            participantId,
            remainder: product % weightSum,
            extra,
          };
        });

        for (const first of ranked) {
          for (const second of ranked) {
            const firstHasPriority =
              first.remainder > second.remainder ||
              (first.remainder === second.remainder && first.participantId < second.participantId);

            if (firstHasPriority) {
              expect(first.extra).toBeGreaterThanOrEqual(second.extra);
            }
          }
        }
      }),
    );
  });
});
