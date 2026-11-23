import { describe, expect, test } from "bun:test";
import * as fc from "fast-check";

import {
  addMoney,
  AmountOverflowError,
  compareMoney,
  type Comparison,
  CURRENCY_EXPONENTS,
  formatMoney,
  fromMinorUnits,
  MAX_AMOUNT_MINOR_UNITS,
  type Money,
  negateMoney,
  parseMoney,
  subtractMoney,
  sumMoney,
} from "../../src/index";

const CAP = BigInt(MAX_AMOUNT_MINOR_UNITS);
const amount = fc.integer({ min: -MAX_AMOUNT_MINOR_UNITS, max: MAX_AMOUNT_MINOR_UNITS });
const money = fc
  .tuple(amount, fc.constantFrom(...CURRENCY_EXPONENTS.keys()))
  .map(([value, currency]) => fromMinorUnits(value, currency));

function eur(value: number): Money {
  return fromMinorUnits(value, "EUR");
}

/** Runs an operation and returns its result, or `undefined` if it exceeded the cap. */
function orOverflow(operation: () => Money): Money | undefined {
  try {
    return operation();
  } catch (error) {
    if (error instanceof AmountOverflowError) {
      return undefined;
    }

    throw error;
  }
}

/** The exact result of an integer computation, or `undefined` if it is beyond the cap. */
function expected(exact: bigint): bigint | undefined {
  return exact > CAP || exact < -CAP ? undefined : exact;
}

function toBigInt(result: Money | undefined): bigint | undefined {
  return result === undefined ? undefined : BigInt(result.amount);
}

describe("money properties", () => {
  test("addition is commutative", () => {
    fc.assert(
      fc.property(amount, amount, (a, b) => {
        expect(orOverflow(() => addMoney(eur(a), eur(b)))).toEqual(
          orOverflow(() => addMoney(eur(b), eur(a))),
        );
      }),
    );
  });

  test("addition is associative", () => {
    fc.assert(
      fc.property(amount, amount, amount, (a, b, c) => {
        const left = orOverflow(() => addMoney(addMoney(eur(a), eur(b)), eur(c)));
        const right = orOverflow(() => addMoney(eur(a), addMoney(eur(b), eur(c))));

        const exact = BigInt(a) + BigInt(b) + BigInt(c);

        for (const result of [left, right]) {
          if (result !== undefined) {
            expect(BigInt(result.amount)).toBe(exact);
          }
        }

        expect(toBigInt(orOverflow(() => sumMoney([eur(a), eur(b), eur(c)], "EUR")))).toBe(
          expected(exact),
        );
      }),
      { examples: [[MAX_AMOUNT_MINOR_UNITS, 1, -1]] },
    );
  });

  test("a - a = 0", () => {
    fc.assert(
      fc.property(money, (a) => {
        expect(subtractMoney(a, a)).toEqual(fromMinorUnits(0, a.currency));
      }),
    );
  });

  test("a + (-a) = 0 and -(-a) = a", () => {
    fc.assert(
      fc.property(money, (a) => {
        expect(addMoney(a, negateMoney(a))).toEqual(fromMinorUnits(0, a.currency));
        expect(negateMoney(negateMoney(a))).toEqual(a);
      }),
    );
  });

  test("every result is exact, or an overflow error when the exact value exceeds the cap", () => {
    fc.assert(
      fc.property(amount, amount, fc.array(amount, { maxLength: 20 }), (a, b, list) => {
        const exactSum = list.reduce((total, value) => total + BigInt(value), 0n);

        expect(toBigInt(orOverflow(() => addMoney(eur(a), eur(b))))).toBe(
          expected(BigInt(a) + BigInt(b)),
        );
        expect(toBigInt(orOverflow(() => subtractMoney(eur(a), eur(b))))).toBe(
          expected(BigInt(a) - BigInt(b)),
        );
        expect(toBigInt(negateMoney(eur(a)))).toBe(-BigInt(a));
        expect(toBigInt(orOverflow(() => sumMoney(list.map(eur), "EUR")))).toBe(expected(exactSum));
      }),
    );
  });

  test("the sum does not depend on the order of the items", () => {
    fc.assert(
      fc.property(fc.array(amount, { maxLength: 20 }), (list) => {
        const sorted = list.toSorted((x, y) => x - y);

        expect(orOverflow(() => sumMoney(list.map(eur), "EUR"))).toEqual(
          orOverflow(() => sumMoney(sorted.map(eur), "EUR")),
        );
      }),
    );
  });

  test("comparison agrees with the sign of the exact difference", () => {
    fc.assert(
      fc.property(amount, amount, (a, b) => {
        expect(compareMoney(eur(a), eur(b))).toBe(Math.sign(a - b) as Comparison);
      }),
    );
  });

  test("parse(format(x)) = x for every currency", () => {
    fc.assert(
      fc.property(money, (a) => {
        expect(parseMoney(formatMoney(a), a.currency)).toEqual(a);
      }),
    );
  });
});
