import { describe, expect, test } from "bun:test";
import {
  BASIS_POINTS_BOUNDS,
  MAX_AMOUNT_MINOR,
  PERCENTAGES_TOTAL_BASIS_POINTS,
  SHARE_WEIGHT_BOUNDS,
  SPLIT_METHODS,
  type SplitMethod,
} from "@spendid/shared";

import {
  BasisPointsOutOfRangeError,
  computeShares,
  fromMinorUnits,
  type Money,
  PercentagesSumMismatchError,
  type ShareInput,
  UnknownSplitMethodError,
  WeightOutOfRangeError,
  MONEY_ERROR_CODES,
} from "../src/index";
import { moneyErrorCodeOf } from "./money/error-code";
import { callUnchecked } from "./unchecked";

const A = "0193a8c2-5e10-7cc1-9a3e-4f2b8d6e1a01";
const B = "0193a8c2-5e10-7cc1-9a3e-4f2b8d6e1a02";

function eur(amount: number): Money {
  return fromMinorUnits(amount, "EUR");
}

const VALID_INPUT: Readonly<Record<SplitMethod, ShareInput>> = {
  even: { participantId: A },
  shares: {
    participantId: A,
    weight: 1,
  },
  amounts: {
    participantId: A,
    amount: eur(100),
  },
  percentages: {
    participantId: A,
    basisPoints: PERCENTAGES_TOTAL_BASIS_POINTS,
  },
};

describe("core follows the limits of @spendid/shared", () => {
  test("MAX_AMOUNT_MINOR is the largest amount of a Money", () => {
    expect(fromMinorUnits(MAX_AMOUNT_MINOR, "EUR").amount).toBe(MAX_AMOUNT_MINOR);
    expect(moneyErrorCodeOf(() => fromMinorUnits(MAX_AMOUNT_MINOR + 1, "EUR"))).toBe(MONEY_ERROR_CODES.amountOverflow);
  });

  test("SHARE_WEIGHT_BOUNDS are the allowed weights of the shares method", () => {
    for (const weight of [SHARE_WEIGHT_BOUNDS.min, SHARE_WEIGHT_BOUNDS.max]) {
      expect(
        computeShares(eur(100), "shares", [
          {
            participantId: A,
            weight,
          },
        ]),
      ).toHaveLength(1);
    }

    for (const weight of [SHARE_WEIGHT_BOUNDS.min - 1, SHARE_WEIGHT_BOUNDS.max + 1]) {
      expect(() =>
        computeShares(eur(100), "shares", [
          {
            participantId: A,
            weight,
          },
        ]),
      ).toThrow(WeightOutOfRangeError);
    }
  });

  test("BASIS_POINTS_BOUNDS are the allowed basis points of the percentages method", () => {
    const rest = PERCENTAGES_TOTAL_BASIS_POINTS - BASIS_POINTS_BOUNDS.min;

    expect(
      computeShares(eur(100), "percentages", [
        {
          participantId: A,
          basisPoints: BASIS_POINTS_BOUNDS.min,
        },
        {
          participantId: B,
          basisPoints: rest,
        },
      ]),
    ).toHaveLength(2);
    expect(() =>
      computeShares(eur(100), "percentages", [
        {
          participantId: A,
          basisPoints: BASIS_POINTS_BOUNDS.min - 1,
        },
      ]),
    ).toThrow(BasisPointsOutOfRangeError);
    expect(() =>
      computeShares(eur(100), "percentages", [
        {
          participantId: A,
          basisPoints: BASIS_POINTS_BOUNDS.max + 1,
        },
      ]),
    ).toThrow(BasisPointsOutOfRangeError);
  });

  test("PERCENTAGES_TOTAL_BASIS_POINTS is the required sum of a percentages split", () => {
    expect(
      computeShares(eur(100), "percentages", [
        {
          participantId: A,
          basisPoints: PERCENTAGES_TOTAL_BASIS_POINTS,
        },
      ]),
    ).toHaveLength(1);
    expect(() =>
      computeShares(eur(100), "percentages", [
        {
          participantId: A,
          basisPoints: PERCENTAGES_TOTAL_BASIS_POINTS - 1,
        },
      ]),
    ).toThrow(PercentagesSumMismatchError);
  });

  test("SPLIT_METHODS are the methods computeShares knows", () => {
    for (const method of SPLIT_METHODS) {
      expect(computeShares(eur(100), method, [VALID_INPUT[method]])).toHaveLength(1);
    }

    expect(() => callUnchecked(computeShares, eur(100), "random", [{ participantId: A }])).toThrow(
      new UnknownSplitMethodError("random", SPLIT_METHODS),
    );
  });
});
