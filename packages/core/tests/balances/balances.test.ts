import { describe, expect, test } from "bun:test";

import { EXPENSE_TYPES, type ExpenseType, MAX_AMOUNT_MINOR } from "@spendid/shared";
import {
  BALANCE_ERROR_CODES,
  BalanceError,
  computeBalances,
  computeShares,
  type ExpenseEntry,
  fromMinorUnits,
  type Money,
  type ParticipantBalance,
  MONEY_ERROR_CODES,
  SPLIT_ERROR_CODES,
} from "../../src/index";
import { balanceErrorOf } from "./error-code";
import { moneyErrorCodeOf } from "../money/error-code";
import { callUnchecked } from "../unchecked";
import { splitErrorCodeOf } from "../splits/error-code";

const A = "0193a8c2-5e10-7cc1-9a3e-4f2b8d6e1a01";
const B = "0193a8c2-5e10-7cc1-9a3e-4f2b8d6e1a02";
const C = "0193a8c2-5e10-7cc1-9a3e-4f2b8d6e1a03";

type BalanceUnits = readonly [participantId: string, amount: bigint];

type Amounts = readonly (readonly [participantId: string, amount: number])[];

function eur(amount: number): Money {
  return fromMinorUnits(amount, "EUR");
}

function expense(total: number, paid: Amounts, owed: Amounts, type: ExpenseType = "expense"): ExpenseEntry {
  return {
    type,
    total: eur(total),
    payers: paid.map(([participantId, amount]) => ({
      participantId,
      amount: eur(amount),
    })),
    shares: owed.map(([participantId, amount]) => ({
      participantId,
      share: eur(amount),
    })),
  };
}

function reimbursement(payer: string, payee: string, amount: number): ExpenseEntry {
  return expense(amount, [[payer, amount]], [[payee, amount]], "reimbursement");
}

function units(balances: readonly ParticipantBalance[]): BalanceUnits[] {
  return balances.map(({ participantId, amount }) => [participantId, amount]);
}

describe("computeBalances", () => {
  test("returns no balance for no expense", () => {
    expect(computeBalances([], "EUR")).toEqual([]);
  });

  test("credits what each participant paid and debits what they owe", () => {
    const balances = computeBalances(
      [
        expense(
          1000,
          [[A, 1000]],
          [
            [A, 500],
            [B, 500],
          ],
        ),
      ],
      "EUR",
    );

    expect(units(balances)).toEqual([
      [A, 500n],
      [B, -500n],
    ]);
  });

  test("credits each payer of an expense with their own amount", () => {
    const balances = computeBalances(
      [
        expense(
          900,
          [
            [B, 600],
            [A, 300],
          ],
          [
            [A, 300],
            [B, 300],
            [C, 300],
          ],
        ),
      ],
      "EUR",
    );

    expect(units(balances)).toEqual([
      [A, 0n],
      [B, 300n],
      [C, -300n],
    ]);
  });

  test("moves a reimbursement from the payer's debt to the payee's credit", () => {
    const debt = expense(
      1000,
      [[A, 1000]],
      [
        [A, 500],
        [B, 500],
      ],
    );

    expect(units(computeBalances([debt, reimbursement(B, A, 300)], "EUR"))).toEqual([
      [A, 200n],
      [B, -200n],
    ]);
    expect(units(computeBalances([debt, reimbursement(B, A, 500)], "EUR"))).toEqual([
      [A, 0n],
      [B, 0n],
    ]);
  });

  test("keeps a participant whose only share is zero, with a zero balance", () => {
    const balances = computeBalances(
      [
        expense(
          100,
          [[A, 100]],
          [
            [B, 100],
            [C, 0],
          ],
        ),
      ],
      "EUR",
    );

    expect(units(balances)).toEqual([
      [A, 100n],
      [B, -100n],
      [C, 0n],
    ]);
  });

  test("accepts the shares computed by computeShares", () => {
    const shares = computeShares(eur(1000), "even", [{ participantId: C }, { participantId: A }, { participantId: B }]);
    const balances = computeBalances(
      [
        {
          type: "expense",
          total: eur(1000),
          payers: [
            {
              participantId: C,
              amount: eur(1000),
            },
          ],
          shares,
        },
      ],
      "EUR",
    );

    expect(units(balances)).toEqual([
      [A, -334n],
      [B, -333n],
      [C, 667n],
    ]);
  });

  test("returns frozen balances sorted by identifier, whatever the input order", () => {
    const first = expense(
      700,
      [[C, 700]],
      [
        [B, 400],
        [A, 300],
      ],
    );
    const second = expense(200, [[A, 200]], [[C, 200]]);
    const forward = computeBalances([first, second], "EUR");
    const backward = computeBalances(
      [
        second,
        {
          ...first,
          shares: first.shares.toReversed(),
        },
      ],
      "EUR",
    );

    expect(Object.isFrozen(forward)).toBe(true);
    expect(forward.every((entry) => Object.isFrozen(entry))).toBe(true);
    expect(forward.map(({ participantId }) => participantId)).toEqual([A, B, C]);
    expect(backward).toEqual(forward);
  });

  test("stays exact beyond 2^53", () => {
    const large = expense(MAX_AMOUNT_MINOR, [[A, MAX_AMOUNT_MINOR]], [[B, MAX_AMOUNT_MINOR]]);
    const count = Math.floor(Number.MAX_SAFE_INTEGER / MAX_AMOUNT_MINOR) + 1;
    const balances = computeBalances(
      Array.from({ length: count }, () => large),
      "EUR",
    );
    const expected = BigInt(count) * BigInt(MAX_AMOUNT_MINOR);

    expect(expected > BigInt(Number.MAX_SAFE_INTEGER)).toBe(true);
    expect(units(balances)).toEqual([
      [A, expected],
      [B, -expected],
    ]);
  });
});

function expectSumMismatch(operation: () => unknown, side: "payers" | "shares", index: number, sum: bigint): void {
  expect(balanceErrorOf(operation)).toMatchObject({
    code: side === "payers" ? BALANCE_ERROR_CODES.payersSumMismatch : BALANCE_ERROR_CODES.sharesSumMismatch,
    message: `The ${side} of the expense at index ${index} sum to ${sum} minor units instead of the total of 1000.`,
  });
}

describe("computeBalances: errors", () => {
  const valid = expense(
    1000,
    [[A, 1000]],
    [
      [A, 500],
      [B, 500],
    ],
  );

  test("rejects an unknown group currency", () => {
    expect(moneyErrorCodeOf(() => computeBalances([], "XYZ"))).toBe(MONEY_ERROR_CODES.unknownCurrency);
  });

  test("rejects an unknown expense type", () => {
    const unknown = {
      ...valid,
      type: "gift",
    };

    expect(balanceErrorOf(() => callUnchecked(computeBalances, [valid, unknown], "EUR"))).toMatchObject({
      code: BALANCE_ERROR_CODES.unknownExpenseType,
      message: `The expense at index 1 has the type "gift", which is not one of ${EXPENSE_TYPES.join(", ")}.`,
    });
  });

  test("rejects a total in another currency", () => {
    const usd = {
      ...valid,
      total: fromMinorUnits(1000, "USD"),
    };

    expect(moneyErrorCodeOf(() => computeBalances([usd], "EUR"))).toBe(MONEY_ERROR_CODES.currencyMismatch);
  });

  test("rejects a total that is not strictly positive", () => {
    expect(splitErrorCodeOf(() => computeBalances([expense(0, [], [])], "EUR"))).toBe(SPLIT_ERROR_CODES.invalidTotal);
    expect(splitErrorCodeOf(() => computeBalances([expense(-100, [[A, -100]], [[B, -100]])], "EUR"))).toBe(
      SPLIT_ERROR_CODES.invalidTotal,
    );
  });

  test("rejects an amount that was not built by the money module", () => {
    const forged = {
      ...valid,
      total: {
        amount: 10.5,
        currency: "EUR",
      },
    };

    expect(moneyErrorCodeOf(() => computeBalances([forged], "EUR"))).toBe(MONEY_ERROR_CODES.invalidAmount);
  });

  test("rejects a reimbursement without exactly one payer and one other payee", () => {
    const shapes: ExpenseEntry[] = [
      expense(
        500,
        [
          [B, 300],
          [C, 200],
        ],
        [[A, 500]],
        "reimbursement",
      ),
      expense(
        500,
        [[B, 500]],
        [
          [A, 300],
          [C, 200],
        ],
        "reimbursement",
      ),
      expense(500, [], [[A, 500]], "reimbursement"),
      expense(500, [[B, 500]], [], "reimbursement"),
      reimbursement(A, A, 500),
    ];

    for (const shape of shapes) {
      expect(balanceErrorOf(() => computeBalances([shape], "EUR"))).toMatchObject({
        code: BALANCE_ERROR_CODES.invalidReimbursement,
        message: "The reimbursement at index 0 does not have exactly one payer and one other participant as payee.",
      });
    }
  });

  test("rejects a payer identifier that is not in lowercase canonical form", () => {
    const upper = A.toUpperCase();

    expect(splitErrorCodeOf(() => computeBalances([expense(1000, [[upper, 1000]], [[B, 1000]])], "EUR"))).toBe(
      SPLIT_ERROR_CODES.invalidParticipantId,
    );
  });

  test("rejects a participant who appears twice among the payers", () => {
    const twice = expense(
      1000,
      [
        [A, 500],
        [A, 500],
      ],
      [[B, 1000]],
    );

    expect(balanceErrorOf(() => computeBalances([twice], "EUR"))).toMatchObject({
      code: BALANCE_ERROR_CODES.duplicatePayer,
      message: `The participant "${A}" appears more than once among the payers of the expense at index 0.`,
    });
  });

  test("rejects a payer amount in another currency", () => {
    const usd: ExpenseEntry = {
      ...valid,
      payers: [
        {
          participantId: A,
          amount: fromMinorUnits(1000, "USD"),
        },
      ],
    };

    expect(moneyErrorCodeOf(() => computeBalances([usd], "EUR"))).toBe(MONEY_ERROR_CODES.currencyMismatch);
  });

  test("rejects a payer amount that is not strictly positive", () => {
    const zero = expense(
      1000,
      [
        [A, 1000],
        [B, 0],
      ],
      [[B, 1000]],
    );
    const negative = expense(
      1000,
      [
        [A, 1100],
        [B, -100],
      ],
      [[B, 1000]],
    );

    expect(balanceErrorOf(() => computeBalances([zero], "EUR"))).toMatchObject({
      code: BALANCE_ERROR_CODES.invalidPayerAmount,
      message: `The payer "${B}" of the expense at index 0 pays 0 minor units instead of a positive amount.`,
    });
    expect(balanceErrorOf(() => computeBalances([negative], "EUR"))).toMatchObject({
      code: BALANCE_ERROR_CODES.invalidPayerAmount,
      message: `The payer "${B}" of the expense at index 0 pays -100 minor units instead of a positive amount.`,
    });
  });

  test("rejects payers that do not sum to the total, or no payer at all", () => {
    expectSumMismatch(() => computeBalances([expense(1000, [[A, 900]], [[B, 1000]])], "EUR"), "payers", 0, 900n);
    expectSumMismatch(() => computeBalances([expense(1000, [], [[B, 1000]])], "EUR"), "payers", 0, 0n);
  });

  test("rejects a share identifier that is not in lowercase canonical form", () => {
    expect(splitErrorCodeOf(() => computeBalances([expense(1000, [[A, 1000]], [["b", 1000]])], "EUR"))).toBe(
      SPLIT_ERROR_CODES.invalidParticipantId,
    );
  });

  test("rejects a participant who appears twice among the shares", () => {
    const twice = expense(
      1000,
      [[A, 1000]],
      [
        [B, 500],
        [B, 500],
      ],
    );

    expect(splitErrorCodeOf(() => computeBalances([twice], "EUR"))).toBe(SPLIT_ERROR_CODES.duplicateParticipant);
  });

  test("rejects a share in another currency", () => {
    const usd: ExpenseEntry = {
      ...valid,
      shares: [
        {
          participantId: B,
          share: fromMinorUnits(1000, "USD"),
        },
      ],
    };

    expect(moneyErrorCodeOf(() => computeBalances([usd], "EUR"))).toBe(MONEY_ERROR_CODES.currencyMismatch);
  });

  test("rejects a negative share", () => {
    const negative = expense(
      1000,
      [[A, 1000]],
      [
        [A, 1100],
        [B, -100],
      ],
    );

    expect(splitErrorCodeOf(() => computeBalances([negative], "EUR"))).toBe(SPLIT_ERROR_CODES.negativeAmount);
  });

  test("rejects shares that do not sum to the total, or no share at all", () => {
    expectSumMismatch(() => computeBalances([expense(1000, [[A, 1000]], [[B, 900]])], "EUR"), "shares", 0, 900n);
    expectSumMismatch(() => computeBalances([expense(1000, [[A, 1000]], [])], "EUR"), "shares", 0, 0n);
  });

  test("reports the first broken rule, in input order", () => {
    const badPayers = expense(1000, [[A, 900]], [[B, 900]]);
    const badShares = expense(1000, [[A, 1000]], [[B, 900]]);

    expectSumMismatch(() => computeBalances([valid, badShares, badPayers], "EUR"), "shares", 1, 900n);
    expectSumMismatch(() => computeBalances([valid, badPayers, badShares], "EUR"), "payers", 1, 900n);
  });

  test("raises balance errors, with a stable code and a full sentence", () => {
    const error = balanceErrorOf(() => computeBalances([expense(1000, [[A, 900]], [[B, 1000]])], "EUR"));

    expect(error).toBeInstanceOf(BalanceError);
    expect(error.code).toBe(BALANCE_ERROR_CODES.payersSumMismatch);
    expect(error.message).toMatch(/^The payers .+\.$/u);
  });
});
