import type { Expense, Participant } from "@spendid/client";
import { MAX_AMOUNT_MINOR } from "@spendid/shared";
import { describe, expect, test } from "vitest";
import {
  largestReimbursement,
  reimbursementAmountOf,
  settlementOf,
  type GroupSettlement,
} from "../../components/balance/settlement";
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

/** The settlement of a group whose expenses all add up. */
function settled(view: LocalGroupView): GroupSettlement {
  const settlement = settlementOf(view);

  if (settlement === undefined) {
    throw new Error("The expenses of the group do not add up.");
  }

  return settlement;
}

/** The balances by name, `?` for an unlisted participant, as plain numbers of minor units. */
function balancesOf(view: LocalGroupView): [string, number][] {
  return settled(view).balances.map(({ name, amount }) => [name ?? "?", Number(amount)]);
}

describe("settlementOf", () => {
  test("gives each participant their balance, largest first, and the settlement plan that settles them", () => {
    const view = viewOf([expenseOf(1)]);

    expect(balancesOf(view)).toEqual([
      ["Ana", 6000],
      ["Ben", -3000],
      ["Chloé", -3000],
    ]);
    expect(settled(view).transfers).toEqual([
      { from: BEN.id, to: ANA.id, amount: 3000n },
      { from: CHLOE.id, to: ANA.id, amount: 3000n },
    ]);
  });

  test("lowers the transfer of a partial reimbursement by its amount", () => {
    const view = viewOf([expenseOf(1), recordedReimbursement(2, 1000)]);

    expect(settled(view).transfers).toEqual([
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

    expect(settled(view).transfers).toEqual([]);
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

  test("gives no settlement when an expense breaks a rule of core", () => {
    const unbalanced = expenseOf(1, { payers: [{ participantId: ANA.id, amountMinor: 5000 }] });

    expect(settlementOf(viewOf([unbalanced]))).toBeUndefined();
  });

  test("lists a participant that expenses name but the group no longer lists, so that balances still add up", () => {
    const balances = balancesOf(viewOf([expenseOf(1)], [ANA, BEN]));

    expect(balances).toHaveLength(3);
    expect(balances).toContainEqual(["?", -3000]);
    expect(balances.reduce((sum, [, amount]) => sum + amount, 0)).toBe(0);
  });
});

describe("reimbursementAmountOf", () => {
  test("reads the amount of a transfer from the settlement plan as it stands", () => {
    expect(reimbursementAmountOf(viewOf([expenseOf(1)]), BEN.id, ANA.id)).toBe(3000);
    expect(reimbursementAmountOf(viewOf([expenseOf(1), recordedReimbursement(2, 1000)]), BEN.id, ANA.id)).toBe(2000);
    expect(reimbursementAmountOf(viewOf([expenseOf(1), recordedReimbursement(2, 3000)]), BEN.id, ANA.id)).toBe(
      undefined,
    );
  });
});

describe("largestReimbursement", () => {
  test("never proposes more than one expense may hold", () => {
    const huge = { from: BEN.id, to: ANA.id, amount: BigInt(MAX_AMOUNT_MINOR) * 3n };

    expect(largestReimbursement(huge)).toBe(BigInt(MAX_AMOUNT_MINOR));
    expect(largestReimbursement({ ...huge, amount: 42n })).toBe(42n);
  });
});
