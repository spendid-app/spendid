import { describe, expect, test } from "bun:test";

import { MAX_AMOUNT_MINOR } from "@spendid/shared";
import {
  computeShares,
  fromMinorUnits,
  type Money,
  type ParticipantShare,
  SPLIT_ERROR_CODES,
  SplitError,
  MONEY_ERROR_CODES,
} from "../../src/index";
import { moneyErrorCodeOf } from "../money/error-code";
import {
  amountsSumMismatchError,
  basisPointsOutOfRangeError,
  duplicateParticipantError,
  invalidParticipantIdError,
  invalidTotalError,
  missingShareValueError,
  negativeShareAmountError,
  noParticipantsError,
  percentagesSumMismatchError,
  unknownSplitMethodError,
  weightOutOfRangeError,
} from "../../src/splits/errors";
import { splitErrorCodeOf } from "./error-code";
import { callUnchecked } from "../unchecked";

const A = "0193a8c2-5e10-7cc1-9a3e-4f2b8d6e1a01";
const B = "0193a8c2-5e10-7cc1-9a3e-4f2b8d6e1a02";
const C = "0193a8c2-5e10-7cc1-9a3e-4f2b8d6e1a03";
const UNKNOWN_METHOD: string = "random";

type ShareUnits = readonly [participantId: string, amount: number];

function eur(amount: number): Money {
  return fromMinorUnits(amount, "EUR");
}

function units(shares: readonly ParticipantShare[]): ShareUnits[] {
  return shares.map(({ participantId, share }) => [participantId, share.amount]);
}

describe("computeShares: even", () => {
  test("gives the extra cent to the smallest identifier", () => {
    const shares = computeShares(eur(1000), "even", [{ participantId: C }, { participantId: A }, { participantId: B }]);

    expect(units(shares)).toEqual([
      [A, 334],
      [B, 333],
      [C, 333],
    ]);
  });

  test("returns frozen shares in the currency of the total", () => {
    const shares = computeShares(fromMinorUnits(7, "JPY"), "even", [{ participantId: A }, { participantId: B }]);

    expect(Object.isFrozen(shares)).toBe(true);
    expect(shares.every((entry) => Object.isFrozen(entry))).toBe(true);
    expect(shares.map(({ share }) => share)).toEqual([fromMinorUnits(4, "JPY"), fromMinorUnits(3, "JPY")]);
  });

  test("gives zero to the last identifiers when there are fewer units than participants", () => {
    expect(units(computeShares(eur(1), "even", [{ participantId: B }, { participantId: A }]))).toEqual([
      [A, 1],
      [B, 0],
    ]);
  });

  test("ignores the fields of the other methods", () => {
    const shares = computeShares(eur(100), "even", [
      {
        participantId: A,
        weight: 9,
        basisPoints: 9000,
        amount: eur(100),
      },
      {
        participantId: B,
        weight: 1,
      },
    ]);

    expect(units(shares)).toEqual([
      [A, 50],
      [B, 50],
    ]);
  });
});

describe("computeShares: shares", () => {
  test("gives the leftover cent to the largest remainder, not to the largest weight", () => {
    const shares = computeShares(eur(10_000), "shares", [
      {
        participantId: A,
        weight: 3,
      },
      {
        participantId: B,
        weight: 2,
      },
      {
        participantId: C,
        weight: 1,
      },
    ]);

    expect(units(shares)).toEqual([
      [A, 5000],
      [B, 3333],
      [C, 1667],
    ]);
  });

  test("accepts the bounds of the weights", () => {
    const shares = computeShares(eur(1001), "shares", [
      {
        participantId: A,
        weight: 1,
      },
      {
        participantId: B,
        weight: 1000,
      },
    ]);

    expect(units(shares)).toEqual([
      [A, 1],
      [B, 1000],
    ]);
  });

  test("splits the cap total exactly", () => {
    const shares = computeShares(eur(MAX_AMOUNT_MINOR), "shares", [
      {
        participantId: A,
        weight: 1000,
      },
      {
        participantId: B,
        weight: 999,
      },
      {
        participantId: C,
        weight: 7,
      },
    ]);

    expect(units(shares)).toEqual([
      [A, 498_504_486_540],
      [B, 498_005_982_054],
      [C, 3_489_531_406],
    ]);
  });

  test.each([0, -1, 1001, 1.5, Number.NaN, Number.POSITIVE_INFINITY])("rejects the weight %p", (weight) => {
    expect(
      splitErrorCodeOf(() =>
        computeShares(eur(100), "shares", [
          {
            participantId: A,
            weight: 1,
          },
          {
            participantId: B,
            weight,
          },
        ]),
      ),
    ).toBe(SPLIT_ERROR_CODES.weightOutOfRange);
  });

  test("rejects a missing weight", () => {
    expect(splitErrorCodeOf(() => computeShares(eur(100), "shares", [{ participantId: A }]))).toBe(
      SPLIT_ERROR_CODES.missingValue,
    );
  });
});

describe("computeShares: percentages", () => {
  test("gives the leftover cent to the largest remainder", () => {
    const shares = computeShares(eur(1000), "percentages", [
      {
        participantId: A,
        basisPoints: 3333,
      },
      {
        participantId: B,
        basisPoints: 3333,
      },
      {
        participantId: C,
        basisPoints: 3334,
      },
    ]);

    expect(units(shares)).toEqual([
      [A, 333],
      [B, 333],
      [C, 334],
    ]);
  });

  test("stays exact when total × basis points exceeds 2^53", () => {
    const shares = computeShares(eur(964_586_122_375), "percentages", [
      {
        participantId: A,
        basisPoints: 9767,
      },
      {
        participantId: B,
        basisPoints: 146,
      },
      {
        participantId: C,
        basisPoints: 87,
      },
    ]);

    expect(964_586_122_375 * 9767).toBeGreaterThan(Number.MAX_SAFE_INTEGER);
    expect(units(shares)).toEqual([
      [A, 942_111_265_724],
      [B, 14_082_957_387],
      [C, 8_391_899_264],
    ]);
  });

  test("accepts a single participant with 10,000 basis points", () => {
    expect(
      units(
        computeShares(eur(MAX_AMOUNT_MINOR), "percentages", [
          {
            participantId: A,
            basisPoints: 10_000,
          },
        ]),
      ),
    ).toEqual([[A, MAX_AMOUNT_MINOR]]);
  });

  test.each([0, 10_001, 33.5])("rejects the basis points %p", (basisPoints) => {
    expect(
      splitErrorCodeOf(() =>
        computeShares(eur(100), "percentages", [
          {
            participantId: A,
            basisPoints,
          },
          {
            participantId: B,
            basisPoints: 10_000 - basisPoints,
          },
        ]),
      ),
    ).toBe(SPLIT_ERROR_CODES.basisPointsOutOfRange);
  });

  test.each([
    [3333, 3333, 3333],
    [5000, 5000, 1],
  ])("rejects basis points that do not sum to 10,000: %p, %p, %p", (first, second, third) => {
    expect(
      splitErrorCodeOf(() =>
        computeShares(eur(100), "percentages", [
          {
            participantId: A,
            basisPoints: first,
          },
          {
            participantId: B,
            basisPoints: second,
          },
          {
            participantId: C,
            basisPoints: third,
          },
        ]),
      ),
    ).toBe(SPLIT_ERROR_CODES.percentagesSumMismatch);
  });

  test("rejects missing basis points", () => {
    expect(
      splitErrorCodeOf(() =>
        computeShares(eur(100), "percentages", [
          {
            participantId: A,
            weight: 10_000,
          },
        ]),
      ),
    ).toBe(SPLIT_ERROR_CODES.missingValue);
  });
});

describe("computeShares: amounts", () => {
  test("keeps the given amounts, zero included", () => {
    const shares = computeShares(eur(1000), "amounts", [
      {
        participantId: C,
        amount: eur(400),
      },
      {
        participantId: A,
        amount: eur(600),
      },
      {
        participantId: B,
        amount: eur(0),
      },
    ]);

    expect(units(shares)).toEqual([
      [A, 600],
      [B, 0],
      [C, 400],
    ]);
  });

  test.each([
    [600, 300],
    [600, 500],
  ])("rejects amounts that do not sum to the total: %p + %p", (first, second) => {
    expect(
      splitErrorCodeOf(() =>
        computeShares(eur(1000), "amounts", [
          {
            participantId: A,
            amount: eur(first),
          },
          {
            participantId: B,
            amount: eur(second),
          },
        ]),
      ),
    ).toBe(SPLIT_ERROR_CODES.amountsSumMismatch);
  });

  test("rejects a negative amount even when the sum matches", () => {
    expect(
      splitErrorCodeOf(() =>
        computeShares(eur(1000), "amounts", [
          {
            participantId: A,
            amount: eur(1100),
          },
          {
            participantId: B,
            amount: eur(-100),
          },
        ]),
      ),
    ).toBe(SPLIT_ERROR_CODES.negativeAmount);
  });

  test("rejects an amount in another currency", () => {
    expect(
      moneyErrorCodeOf(() =>
        computeShares(eur(1000), "amounts", [
          {
            participantId: A,
            amount: fromMinorUnits(1000, "USD"),
          },
        ]),
      ),
    ).toBe(MONEY_ERROR_CODES.currencyMismatch);
  });

  test("rejects an amount that is not a safe integer", () => {
    const amount: Money = {
      amount: 0.5,
      currency: "EUR",
    };

    expect(
      moneyErrorCodeOf(() =>
        computeShares(eur(1000), "amounts", [
          {
            participantId: A,
            amount,
          },
        ]),
      ),
    ).toBe(MONEY_ERROR_CODES.invalidAmount);
  });

  test("rejects a missing amount", () => {
    expect(
      splitErrorCodeOf(() =>
        computeShares(eur(1000), "amounts", [
          {
            participantId: A,
            weight: 1,
          },
        ]),
      ),
    ).toBe(SPLIT_ERROR_CODES.missingValue);
  });
});

describe("computeShares: common rules", () => {
  test.each([0, -1])("rejects the total %p", (amount) => {
    expect(splitErrorCodeOf(() => computeShares(eur(amount), "even", [{ participantId: A }]))).toBe(
      SPLIT_ERROR_CODES.invalidTotal,
    );
  });

  test("rejects a total beyond the cap that was not built by the money module", () => {
    const total: Money = {
      amount: 2 ** 53 - 1,
      currency: "EUR",
    };

    expect(splitErrorCodeOf(() => computeShares(total, "even", [{ participantId: A }]))).toBe(
      SPLIT_ERROR_CODES.invalidTotal,
    );
  });

  test("rejects a total in an unknown currency", () => {
    const total: Money = {
      amount: 100,
      currency: "ABC",
    };

    expect(moneyErrorCodeOf(() => computeShares(total, "even", [{ participantId: A }]))).toBe(
      MONEY_ERROR_CODES.unknownCurrency,
    );
  });

  test("reports an unknown currency before an invalid total", () => {
    const total: Money = {
      amount: 0,
      currency: "ABC",
    };

    expect(moneyErrorCodeOf(() => computeShares(total, "even", [{ participantId: A }]))).toBe(
      MONEY_ERROR_CODES.unknownCurrency,
    );
  });

  test("rejects an unknown method", () => {
    expect(splitErrorCodeOf(() => callUnchecked(computeShares, eur(100), UNKNOWN_METHOD, [{ participantId: A }]))).toBe(
      SPLIT_ERROR_CODES.unknownMethod,
    );
  });

  test("rejects an empty list of participants", () => {
    expect(splitErrorCodeOf(() => computeShares(eur(100), "even", []))).toBe(SPLIT_ERROR_CODES.noParticipants);
  });

  test("rejects a duplicate participant", () => {
    expect(splitErrorCodeOf(() => computeShares(eur(100), "even", [{ participantId: A }, { participantId: A }]))).toBe(
      SPLIT_ERROR_CODES.duplicateParticipant,
    );
  });

  test.each([
    "0193A8C2-5E10-7CC1-9A3E-4F2B8D6E1A01",
    "0193a8c25e107cc19a3e4f2b8d6e1a01",
    "{0193a8c2-5e10-7cc1-9a3e-4f2b8d6e1a01}",
    " 0193a8c2-5e10-7cc1-9a3e-4f2b8d6e1a01",
    "0193a8c2-5e10-7cc1-9a3e-4f2b8d6e1a0g",
    "",
  ])("rejects the identifier %p", (participantId) => {
    expect(splitErrorCodeOf(() => computeShares(eur(100), "even", [{ participantId }]))).toBe(
      SPLIT_ERROR_CODES.invalidParticipantId,
    );
  });

  test("reports the first failure in the documented order", () => {
    expect(splitErrorCodeOf(() => callUnchecked(computeShares, eur(0), UNKNOWN_METHOD, []))).toBe(
      SPLIT_ERROR_CODES.invalidTotal,
    );
    expect(splitErrorCodeOf(() => callUnchecked(computeShares, eur(100), UNKNOWN_METHOD, []))).toBe(
      SPLIT_ERROR_CODES.unknownMethod,
    );
    expect(
      splitErrorCodeOf(() =>
        computeShares(eur(100), "shares", [
          {
            participantId: A,
            weight: 0,
          },
          {
            participantId: A,
            weight: 1,
          },
        ]),
      ),
    ).toBe(SPLIT_ERROR_CODES.weightOutOfRange);
    expect(
      splitErrorCodeOf(() =>
        computeShares(eur(100), "percentages", [
          {
            participantId: A,
            basisPoints: 1,
          },
          {
            participantId: A,
            basisPoints: 0,
          },
        ]),
      ),
    ).toBe(SPLIT_ERROR_CODES.duplicateParticipant);
  });
});

describe("split errors", () => {
  test.each([
    [
      invalidTotalError(0n, MAX_AMOUNT_MINOR),
      SPLIT_ERROR_CODES.invalidTotal,
      "The total 0 is not a positive amount of at most 1000000000000 minor units.",
    ],
    [
      unknownSplitMethodError("random", ["even", "shares"]),
      SPLIT_ERROR_CODES.unknownMethod,
      'The split method "random" is not one of even, shares.',
    ],
    [noParticipantsError(), SPLIT_ERROR_CODES.noParticipants, "A split needs at least one participant."],
    [
      invalidParticipantIdError("x"),
      SPLIT_ERROR_CODES.invalidParticipantId,
      'The participant identifier "x" is not a lowercase canonical UUID.',
    ],
    [
      duplicateParticipantError(A),
      SPLIT_ERROR_CODES.duplicateParticipant,
      `The participant "${A}" appears more than once in the split.`,
    ],
    [
      missingShareValueError(A, "weight", "shares"),
      SPLIT_ERROR_CODES.missingValue,
      `The participant "${A}" has no weight, required by the shares split method.`,
    ],
    [
      weightOutOfRangeError(A, 0, {
        min: 1,
        max: 1000,
      }),
      SPLIT_ERROR_CODES.weightOutOfRange,
      `The weight 0 of the participant "${A}" is not an integer from 1 to 1000.`,
    ],
    [
      basisPointsOutOfRangeError(A, 0, {
        min: 1,
        max: 10_000,
      }),
      SPLIT_ERROR_CODES.basisPointsOutOfRange,
      `The basis points 0 of the participant "${A}" are not an integer from 1 to 10000.`,
    ],
    [
      negativeShareAmountError(A, -5n),
      SPLIT_ERROR_CODES.negativeAmount,
      `The amount -5 of the participant "${A}" is negative.`,
    ],
    [
      percentagesSumMismatchError(9999n, 10_000),
      SPLIT_ERROR_CODES.percentagesSumMismatch,
      "The basis points sum to 9999 instead of 10000.",
    ],
    [
      amountsSumMismatchError(900n, 1000n),
      SPLIT_ERROR_CODES.amountsSumMismatch,
      "The amounts sum to 900 minor units instead of the total of 1000.",
    ],
  ])("gives %s a stable code and a full sentence", (error, code, message) => {
    expect(error).toBeInstanceOf(SplitError);
    expect(error.code).toBe(code);
    expect(error.message).toBe(message);
    expect(error.name).toBe("SplitError");
  });

  test("uses distinct codes", () => {
    const codes = Object.values(SPLIT_ERROR_CODES);

    expect(new Set(codes).size).toBe(codes.length);
  });
});
