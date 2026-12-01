import { describe, expect, test } from "bun:test";
import type { ExpenseInput } from "../src/models/expenses";
import { computeExpenseParts } from "../src/services/expense-parts";
import { CoreRuleRejection, MutationRejection } from "../src/utils/errors";
import { mutationRejectionOutcome } from "./rejection";
import type { RejectionOutcome } from "./rejection";

const ALICE = "0190a5c0-0000-7000-8000-000000000501";
const BOB = "0190a5c0-0000-7000-8000-000000000502";
const CAROL = "0190a5c0-0000-7000-8000-000000000503";

type ExpenseChanges = Partial<ExpenseInput>;

function expense(changes: ExpenseChanges = {}): ExpenseInput {
  return {
    type: "expense",
    title: "Dinner",
    description: null,
    date: "2026-05-01",
    amountMinor: 1000,
    currencyCode: "EUR",
    splitMethod: "even",
    categoryId: null,
    payers: [
      {
        participantId: ALICE,
        amountMinor: 1000,
      },
    ],
    shares: [{ participantId: CAROL }, { participantId: ALICE }, { participantId: BOB }],
    ...changes,
  };
}

function reimbursement(changes: ExpenseChanges = {}): ExpenseInput {
  return expense({
    type: "reimbursement",
    title: "Reimbursement",
    amountMinor: 500,
    payers: [
      {
        participantId: BOB,
        amountMinor: 500,
      },
    ],
    shares: [{ participantId: ALICE }],
    ...changes,
  });
}

function rejection(input: ExpenseInput): RejectionOutcome | undefined {
  try {
    computeExpenseParts(input, "EUR");
  } catch (error) {
    return mutationRejectionOutcome(error);
  }

  return undefined;
}

describe("computeExpenseParts", () => {
  test("splits evenly by largest remainder, in the order of the identifiers, with an input of 1 each", () => {
    expect(computeExpenseParts(expense(), "EUR")).toEqual({
      payers: [
        {
          participantId: ALICE,
          amount: 1000,
        },
      ],
      shares: [
        {
          participantId: ALICE,
          input: 1,
          amount: 334,
        },
        {
          participantId: BOB,
          input: 1,
          amount: 333,
        },
        {
          participantId: CAROL,
          input: 1,
          amount: 333,
        },
      ],
    });
  });

  test.each([
    [
      "shares",
      [
        {
          participantId: ALICE,
          weight: 3,
        },
        {
          participantId: BOB,
          weight: 1,
        },
      ],
      [3, 1],
      [750, 250],
    ],
    [
      "percentages",
      [
        {
          participantId: ALICE,
          basisPoints: 2500,
        },
        {
          participantId: BOB,
          basisPoints: 7500,
        },
      ],
      [2500, 7500],
      [250, 750],
    ],
    [
      "amounts",
      [
        {
          participantId: ALICE,
          amountMinor: 1000,
        },
        {
          participantId: BOB,
          amountMinor: 0,
        },
      ],
      [1000, 0],
      [1000, 0],
    ],
  ] as const)(
    "stores the input of each share of a %s split next to its computed share",
    (method, shares, inputs, amounts) => {
      const parts = computeExpenseParts(
        expense({
          splitMethod: method,
          shares: [...shares],
        }),
        "EUR",
      );

      expect(parts.shares.map((share) => share.input)).toEqual([...inputs]);
      expect(parts.shares.map((share) => share.amount)).toEqual([...amounts]);
    },
  );

  test("ignores the inputs of another split method", () => {
    const parts = computeExpenseParts(
      expense({
        shares: [
          {
            participantId: ALICE,
            weight: 9,
          },
          {
            participantId: BOB,
            amountMinor: 900,
          },
        ],
      }),
      "EUR",
    );

    expect(parts.shares).toEqual([
      {
        participantId: ALICE,
        input: 1,
        amount: 500,
      },
      {
        participantId: BOB,
        input: 1,
        amount: 500,
      },
    ]);
  });

  test("accepts a reimbursement with one payer and one other participant as payee", () => {
    expect(computeExpenseParts(reimbursement(), "EUR").shares).toEqual([
      {
        participantId: ALICE,
        input: 1,
        amount: 500,
      },
    ]);
  });

  test.each([
    [
      "amounts that do not sum to the total",
      expense({
        splitMethod: "amounts",
        shares: [
          {
            participantId: ALICE,
            amountMinor: 600,
          },
          {
            participantId: BOB,
            amountMinor: 300,
          },
        ],
      }),
      "split.amounts_sum_mismatch",
    ],
    [
      "basis points that do not sum to 100 %",
      expense({
        splitMethod: "percentages",
        shares: [
          {
            participantId: ALICE,
            basisPoints: 5000,
          },
        ],
      }),
      "split.percentages_sum_mismatch",
    ],
    [
      "a share without the input of its method",
      expense({
        splitMethod: "shares",
        shares: [{ participantId: ALICE }],
      }),
      "split.missing_value",
    ],
    [
      "a participant concerned twice",
      expense({ shares: [{ participantId: ALICE }, { participantId: ALICE }] }),
      "split.duplicate_participant",
    ],
    [
      "payers that do not sum to the total",
      expense({
        payers: [
          {
            participantId: ALICE,
            amountMinor: 999,
          },
        ],
      }),
      "balance.payers_sum_mismatch",
    ],
    [
      "a payer listed twice",
      expense({
        payers: [
          {
            participantId: ALICE,
            amountMinor: 500,
          },
          {
            participantId: ALICE,
            amountMinor: 500,
          },
        ],
      }),
      "balance.duplicate_payer",
    ],
    [
      "a reimbursement with two payees",
      reimbursement({ shares: [{ participantId: ALICE }, { participantId: CAROL }] }),
      "balance.invalid_reimbursement",
    ],
    [
      "a reimbursement with two payers",
      reimbursement({
        payers: [
          {
            participantId: BOB,
            amountMinor: 250,
          },
          {
            participantId: CAROL,
            amountMinor: 250,
          },
        ],
      }),
      "balance.invalid_reimbursement",
    ],
    [
      "a reimbursement to oneself",
      reimbursement({ shares: [{ participantId: BOB }] }),
      "balance.invalid_reimbursement",
    ],
  ])("rejects %s with invalid_mutation and the code of core as its detail", (_case, input, detail) => {
    expect(rejection(input)).toEqual({
      code: "invalid_mutation",
      detail,
    });
  });

  test("keeps amounts out of the message of the rejection", () => {
    let message = "";

    try {
      computeExpenseParts(
        expense({
          payers: [
            {
              participantId: ALICE,
              amountMinor: 987,
            },
          ],
        }),
        "EUR",
      );
    } catch (error) {
      message = error instanceof Error ? error.message : "";
    }

    expect(message).toBe("The inputs of the mutation break the rule balance.payers_sum_mismatch of core.");
  });
});

describe("MutationRejection", () => {
  test("has no detail outside the rules of core", () => {
    expect(new MutationRejection("currency_mismatch", "The currencies differ.").detail).toBeNull();
  });
});

describe("CoreRuleRejection", () => {
  test("takes the message it is given, with the code of the rule as its detail", () => {
    const sumRejection = new CoreRuleRejection("balance.shares_sum_mismatch", "The shares do not sum to the amount.");

    expect(sumRejection.message).toBe("The shares do not sum to the amount.");
    expect(mutationRejectionOutcome(sumRejection)).toEqual({
      code: "invalid_mutation",
      detail: "balance.shares_sum_mismatch",
    });
  });
});
