import { describe, expect, test } from "bun:test";

import { EXPENSE_TYPES } from "@spendid/shared";
import fixtureFile from "../../../fixtures/settlement.json" with { type: "json" };
import {
  BalanceError,
  computeBalances,
  computeSettlementPlan,
  type ExpenseEntry,
  fromBigIntMinorUnits,
  MoneyError,
  SplitError,
} from "../../src/index";

type FixtureAmount = {
  readonly participantId: string;
  readonly amount: string;
};

type FixtureExpense = {
  readonly type: string;
  readonly total: string;
  readonly currency?: string;
  readonly repeat?: number;
  readonly payers: readonly FixtureAmount[];
  readonly shares: readonly FixtureAmount[];
};

type FixtureTransfer = {
  readonly from: string;
  readonly to: string;
  readonly amount: string;
};

type FixtureSettlement = {
  readonly balances: readonly FixtureAmount[];
  readonly transfers: readonly FixtureTransfer[];
};

type FixtureExpectation = FixtureSettlement | { readonly error: string };

type FixtureCase = {
  readonly name: string;
  readonly description: string;
  readonly currency: string;
  readonly expenses: readonly FixtureExpense[];
  readonly expected: FixtureExpectation;
};

type FixtureFile = {
  readonly description: string;
  readonly cases: readonly FixtureCase[];
};

const file: FixtureFile = fixtureFile;

const CASE_NAMES: readonly string[] = [
  "empty-list",
  "two-participants-one-expense",
  "three-participants-even-split",
  "multiple-payers",
  "crossed-expenses",
  "chain-reduced-to-one-transfer",
  "reimbursement-settles-debt",
  "partial-reimbursement",
  "tie-by-identifier-first-order",
  "tie-by-identifier-second-order",
  "greedy-not-optimal",
  "balance-beyond-2-pow-53",
  "ten-participants-nine-transfers",
  "payers-sum-mismatch",
  "shares-sum-mismatch",
  "currency-mismatch",
  "duplicate-payer",
  "zero-payer-amount",
  "negative-share",
  "reimbursement-to-self",
  "reimbursement-with-two-payers",
  "duplicate-share",
  "invalid-total",
  "unknown-group-currency",
  "currency-mismatch-before-invalid-total",
  "invalid-total-before-reimbursement-shape",
  "reimbursement-shape-before-payers",
  "duplicate-payer-before-payer-amount",
  "payers-before-shares",
  "negative-share-before-shares-sum",
  "first-expense-fault-wins",
];

function toEntry(expense: FixtureExpense, groupCurrency: string): ExpenseEntry {
  const type = EXPENSE_TYPES.find((candidate) => candidate === expense.type);

  if (type === undefined) {
    throw new Error(`The fixture expense type "${expense.type}" is unknown.`);
  }

  const currency = expense.currency ?? groupCurrency;

  return {
    type,
    total: fromBigIntMinorUnits(BigInt(expense.total), currency),
    payers: expense.payers.map(({ participantId, amount }) => ({
      participantId,
      amount: fromBigIntMinorUnits(BigInt(amount), currency),
    })),
    shares: expense.shares.map(({ participantId, amount }) => ({
      participantId,
      share: fromBigIntMinorUnits(BigInt(amount), currency),
    })),
  };
}

function run(fixture: FixtureCase): FixtureExpectation {
  try {
    const expenses = fixture.expenses.flatMap((expense) => {
      const entry = toEntry(expense, fixture.currency);

      return Array.from({ length: expense.repeat ?? 1 }, () => entry);
    });
    const balances = computeBalances(expenses, fixture.currency);

    return {
      balances: balances.map(({ participantId, amount }) => ({
        participantId,
        amount: String(amount),
      })),
      transfers: computeSettlementPlan(balances).map(({ from, to, amount }) => ({
        from,
        to,
        amount: String(amount),
      })),
    };
  } catch (error) {
    if (error instanceof BalanceError || error instanceof SplitError || error instanceof MoneyError) {
      return { error: error.code };
    }

    throw error;
  }
}

function settlementOf(fixture: FixtureCase): FixtureSettlement | undefined {
  return "balances" in fixture.expected ? fixture.expected : undefined;
}

describe("settlement fixtures", () => {
  test("has exactly the known cases, with unique names", () => {
    const names = file.cases.map((fixture) => fixture.name);

    expect(names).toEqual([...CASE_NAMES]);
    expect(new Set(names).size).toBe(names.length);
  });

  test.each(file.cases.map((fixture) => [fixture.name, fixture] as const))("%s", (_name, fixture) => {
    expect(run(fixture)).toEqual(fixture.expected);
  });

  test("expects balances that sum to zero and a plan that settles them in at most n - 1 transfers", () => {
    for (const fixture of file.cases) {
      const settlement = settlementOf(fixture);

      if (settlement !== undefined) {
        const remaining = new Map(
          settlement.balances.map(({ participantId, amount }) => [participantId, BigInt(amount)]),
        );
        const nonZero = [...remaining.values()].filter((amount) => amount !== 0n).length;

        expect([...remaining.values()].reduce((sum, amount) => sum + amount, 0n)).toBe(0n);
        expect(settlement.transfers.length).toBeLessThanOrEqual(Math.max(nonZero - 1, 0));

        for (const { from, to, amount } of settlement.transfers) {
          remaining.set(from, (remaining.get(from) ?? 0n) + BigInt(amount));
          remaining.set(to, (remaining.get(to) ?? 0n) - BigInt(amount));
        }

        expect([...remaining.values()].every((amount) => amount === 0n)).toBe(true);
      }
    }
  });

  test("expects the same result for the two orders of the tie case", () => {
    const [first, second] = ["tie-by-identifier-first-order", "tie-by-identifier-second-order"].map(
      (name) => file.cases.find((fixture) => fixture.name === name)?.expected,
    );

    expect(first).toBeDefined();
    expect(second).toEqual(first);
  });
});
