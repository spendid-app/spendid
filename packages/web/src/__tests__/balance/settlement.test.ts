import type { Expense, Participant } from "@spendid/client";
import { MAX_AMOUNT_MINOR } from "@spendid/shared";
import { describe, expect, test } from "vitest";
import { largestReimbursement, reimbursementOf, settlementOf } from "../../components/balance/settlement";
import type { LocalGroupView } from "../../sync/projection";
import { ANA, BEN, CHLOE, DAN, expenseOf, reimbursementOf as recordedReimbursement, tripIn } from "../support/expenses";

function viewOf(expenses: Expense[], participants: Participant[] = [ANA, BEN, CHLOE]): LocalGroupView {
  return {
    group: tripIn("EUR"),
    participants,
    categories: [],
    memberships: [],
    expenses,
    media: [],
    unsentCount: 0,
  };
}

/** The balances by name, as plain numbers of minor units. */
function balancesOf(view: LocalGroupView): [string, number][] {
  return settlementOf(view).balances.map(({ participant, amount }) => [participant.name, Number(amount)]);
}

describe("settlementOf", () => {
  test("gives each participant their balance, largest first, and the settlement plan that settles them", () => {
    const view = viewOf([expenseOf(1)]);

    expect(balancesOf(view)).toEqual([
      ["Ana", 6000],
      ["Ben", -3000],
      ["Chloé", -3000],
    ]);
    expect(settlementOf(view).transfers).toEqual([
      { from: BEN.id, to: ANA.id, amount: 3000n },
      { from: CHLOE.id, to: ANA.id, amount: 3000n },
    ]);
  });

  test("lowers the transfer of a partial reimbursement by its amount", () => {
    const view = viewOf([expenseOf(1), recordedReimbursement(2, 1000)]);

    expect(settlementOf(view).transfers).toEqual([
      { from: CHLOE.id, to: ANA.id, amount: 3000n },
      { from: BEN.id, to: ANA.id, amount: 2000n },
    ]);
  });

  test("leaves no transfer once everyone is reimbursed", () => {
    const chloeBack = expenseOf(3, {
      type: "reimbursement",
      categoryId: null,
      amountMinor: 3000,
      payers: [{ participantId: CHLOE.id, amountMinor: 3000 }],
      shares: [{ participantId: ANA.id, shareMinor: 3000 }],
    });
    const view = viewOf([expenseOf(1), recordedReimbursement(2, 3000), chloeBack]);

    expect(settlementOf(view).transfers).toEqual([]);
    expect(balancesOf(view).map(([, amount]) => amount)).toEqual([0, 0, 0]);
  });

  test("lists an archived participant only while their balance is not settled", () => {
    const danPaid = expenseOf(1, {
      payers: [{ participantId: DAN.id, amountMinor: 9000 }],
      shares: [
        { participantId: ANA.id, shareMinor: 4500 },
        { participantId: DAN.id, shareMinor: 4500 },
      ],
    });

    expect(balancesOf(viewOf([danPaid], [ANA, BEN, DAN]))).toEqual([
      ["Dan", 4500],
      ["Ben", 0],
      ["Ana", -4500],
    ]);
    expect(balancesOf(viewOf([], [ANA, BEN, DAN]))).toEqual([
      ["Ana", 0],
      ["Ben", 0],
    ]);
  });

  test("leaves out an entry of a type this version does not know", () => {
    expect(balancesOf(viewOf([expenseOf(1, { type: "transfer" })]))).toEqual([
      ["Ana", 0],
      ["Ben", 0],
      ["Chloé", 0],
    ]);
  });
});

describe("reimbursementOf", () => {
  test("has the debtor pay the creditor the amount given", () => {
    const expense = reimbursementOf({ from: BEN.id, to: ANA.id, amount: 3000n }, 1200, {
      title: "Ben reimburses Ana",
      date: "2026-12-21",
      currency: "EUR",
    });

    expect(expense).toMatchObject({
      type: "reimbursement",
      amountMinor: 1200,
      currencyCode: "EUR",
      payers: [{ participantId: BEN.id, amountMinor: 1200 }],
      shares: [{ participantId: ANA.id }],
    });
  });

  test("never proposes more than one expense may hold", () => {
    const huge = { from: BEN.id, to: ANA.id, amount: BigInt(MAX_AMOUNT_MINOR) * 3n };

    expect(largestReimbursement(huge)).toBe(BigInt(MAX_AMOUNT_MINOR));
    expect(largestReimbursement({ ...huge, amount: 42n })).toBe(42n);
  });
});
