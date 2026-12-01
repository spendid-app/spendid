import { describe, expect, test } from "bun:test";
import { EXPENSE_TITLE_LENGTH, MAX_AMOUNT_MINOR } from "@spendid/shared";
import { expenseDeleteMutationSchema, expenseUpsertMutationSchema } from "../src/models/expenses";

const PAYER_ID = "0190a5c0-0000-7000-8000-000000000401";
const SHARER_ID = "0190a5c0-0000-7000-8000-000000000402";

type ShareBody = Readonly<Record<string, unknown>>;

type ExpenseBody = Readonly<Record<string, unknown>>;

function expenseBody(changes: ExpenseBody = {}): ExpenseBody {
  return {
    type: "expense",
    title: "Dinner",
    date: "2026-05-01",
    amountMinor: 3000,
    currencyCode: "EUR",
    splitMethod: "even",
    payers: [
      {
        participantId: PAYER_ID,
        amountMinor: 3000,
      },
    ],
    shares: [{ participantId: PAYER_ID }, { participantId: SHARER_ID }],
    ...changes,
  };
}

function upsertBody(expense: ExpenseBody): Readonly<Record<string, unknown>> {
  return {
    type: "expense.upsert",
    mutationId: "0190a5c0-0000-7000-8000-000000000403",
    entityId: "0190a5c0-0000-7000-8000-000000000404",
    expense,
  };
}

function accepts(expense: ExpenseBody): boolean {
  return expenseUpsertMutationSchema.safeParse(upsertBody(expense)).success;
}

function withShares(shares: readonly ShareBody[]): ExpenseBody {
  return expenseBody({
    splitMethod: "amounts",
    shares,
  });
}

describe("expense mutation inputs", () => {
  test("trims the title, stores every identifier in lowercase and defaults the description and category", () => {
    const parsed = expenseUpsertMutationSchema.parse({
      ...upsertBody(
        expenseBody({
          title: "  Dinner  ",
          payers: [
            {
              participantId: PAYER_ID.toUpperCase(),
              amountMinor: 3000,
            },
          ],
          shares: [{ participantId: SHARER_ID.toUpperCase() }],
        }),
      ),
      entityId: "0190A5C0-0000-7000-8000-000000000404",
    });

    expect(parsed.entityId).toBe("0190a5c0-0000-7000-8000-000000000404");
    expect(parsed.expense).toEqual({
      type: "expense",
      title: "Dinner",
      description: null,
      date: "2026-05-01",
      amountMinor: 3000,
      currencyCode: "EUR",
      splitMethod: "even",
      categoryId: null,
      payers: [
        {
          participantId: PAYER_ID,
          amountMinor: 3000,
        },
      ],
      shares: [{ participantId: SHARER_ID }],
    });
  });

  test.each([
    ["shareMinor", 1500],
    ["share", 1500],
    ["inputAmountMinor", 1500],
  ])("refuses a share that carries the field %s, which only the server computes", (field, value) => {
    expect(
      accepts(
        withShares([
          {
            participantId: PAYER_ID,
            amountMinor: 3000,
            [field]: value,
          },
        ]),
      ),
    ).toBe(false);
  });

  test("accepts a share of zero, which an amounts split may give", () => {
    expect(
      accepts(
        withShares([
          {
            participantId: PAYER_ID,
            amountMinor: 3000,
          },
          {
            participantId: SHARER_ID,
            amountMinor: 0,
          },
        ]),
      ),
    ).toBe(true);
  });

  test.each([
    ["a total of zero", { amountMinor: 0 }],
    ["a total above the cap", { amountMinor: MAX_AMOUNT_MINOR + 1 }],
    ["a total that is not an integer", { amountMinor: 10.5 }],
    [
      "a payer amount of zero",
      {
        payers: [
          {
            participantId: PAYER_ID,
            amountMinor: 0,
          },
        ],
      },
    ],
    ["no payer", { payers: [] }],
    ["no participant concerned", { shares: [] }],
    ["an empty title", { title: "  " }],
    ["a title longer than the limit", { title: "a".repeat(EXPENSE_TITLE_LENGTH.max + 1) }],
    ["a date with a time", { date: "2026-05-01T12:00:00Z" }],
    ["an unknown currency", { currencyCode: "ZZZ" }],
    ["an unknown split method", { splitMethod: "random" }],
    ["an unknown type", { type: "gift" }],
  ])("refuses %s", (_case, changes) => {
    expect(accepts(expenseBody(changes))).toBe(false);
  });

  test.each([
    ["a weight of zero", { weight: 0 }],
    ["a weight above the maximum", { weight: 1001 }],
    ["basis points of zero", { basisPoints: 0 }],
    ["basis points above 100 %", { basisPoints: 10_001 }],
    ["a negative amount", { amountMinor: -1 }],
  ])("refuses a share input with %s", (_case, input) => {
    expect(
      accepts(
        withShares([
          {
            participantId: PAYER_ID,
            ...input,
          },
        ]),
      ),
    ).toBe(false);
  });

  test("refuses a delete without a base revision", () => {
    expect(
      expenseDeleteMutationSchema.safeParse({
        type: "expense.delete",
        mutationId: "0190a5c0-0000-7000-8000-000000000403",
        entityId: "0190a5c0-0000-7000-8000-000000000404",
      }).success,
    ).toBe(false);
  });
});
