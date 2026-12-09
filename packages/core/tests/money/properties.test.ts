import { describe, expect, test } from "bun:test";
import * as fc from "fast-check";

import { MAX_AMOUNT_MINOR } from "@spendid/shared";
import {
  addMoney,
  compareMoney,
  type Comparison,
  CURRENCY_CODES,
  formatMoney,
  fromMinorUnits,
  type Money,
  negateMoney,
  parseMoney,
  subtractMoney,
  sumMoney,
  MONEY_ERROR_CODES,
  MoneyError,
} from "../../src/index";

const CAP = BigInt(MAX_AMOUNT_MINOR);
const amount = fc.integer({
  min: -MAX_AMOUNT_MINOR,
  max: MAX_AMOUNT_MINOR,
});
const money = fc
  .tuple(amount, fc.constantFrom(...CURRENCY_CODES))
  .map(([value, currency]) => fromMinorUnits(value, currency));

function eur(value: number): Money {
  return fromMinorUnits(value, "EUR");
}

function orOverflow(operation: () => Money): Money | undefined {
  try {
    return operation();
  } catch (error) {
    if (error instanceof MoneyError && error.code === MONEY_ERROR_CODES.amountOverflow) {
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
        expect(orOverflow(() => addMoney(eur(a), eur(b)))).toEqual(orOverflow(() => addMoney(eur(b), eur(a))));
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

        expect(toBigInt(orOverflow(() => sumMoney([eur(a), eur(b), eur(c)], "EUR")))).toBe(expected(exact));
      }),
      { examples: [[MAX_AMOUNT_MINOR, 1, -1]] },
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

        expect(toBigInt(orOverflow(() => addMoney(eur(a), eur(b))))).toBe(expected(BigInt(a) + BigInt(b)));
        expect(toBigInt(orOverflow(() => subtractMoney(eur(a), eur(b))))).toBe(expected(BigInt(a) - BigInt(b)));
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
        const sign: Comparison = a < b ? -1 : a > b ? 1 : 0;

        expect(compareMoney(eur(a), eur(b))).toBe(sign);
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
