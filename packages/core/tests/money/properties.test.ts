import { describe, expect, test } from "bun:test";
import * as fc from "fast-check";

import { MAX_AMOUNT_MINOR } from "@spendid/shared";
import { CURRENCY_CODES, formatMoney, fromMinorUnits, parseMoney } from "../../src/index";

const amount = fc.integer({ min: -MAX_AMOUNT_MINOR, max: MAX_AMOUNT_MINOR });
const money = fc
  .tuple(amount, fc.constantFrom(...CURRENCY_CODES))
  .map(([value, currency]) => fromMinorUnits(value, currency));

describe("money properties", () => {
  test("parse(format(x)) = x for every currency", async () => {
    await fc.assert(
      fc.property(money, (a) => {
        expect(parseMoney(formatMoney(a), a.currency)).toEqual(a);
      }),
    );
  });
});
