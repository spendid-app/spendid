import type { Expense } from "@spendid/client";
import { describe, expect, test } from "vitest";
import type { Translate } from "../../components/auth/schemas";
import { previewShares, type ExpenseFormContext, type ExpenseFormState } from "../../components/expenses/expenseForm";
import {
  duplicatedExpenseState,
  editedExpenseState,
  knowsSplitMethod,
  newExpenseState,
  offeredParticipants,
} from "../../components/expenses/expenseFormState";
import { expenseFormSchema } from "../../components/expenses/schemas";
import type { LocalGroupView } from "../../sync/projection";
import { ANA, BEN, CHLOE, DAN, expenseOf, reimbursementOf, RESTAURANT, tripIn } from "../support/expenses";

/** A translator that writes the key and its parameters, so that a test reads which message a check chose. */
const keys: Translate = (key, named) =>
  named === undefined || Object.keys(named).length === 0 ? key : `${key} ${JSON.stringify(named)}`;

const TODAY = "2026-12-18";

function viewIn(currencyCode: string, expenses: Expense[] = []): LocalGroupView {
  return {
    group: tripIn(currencyCode),
    participants: [ANA, BEN, CHLOE, DAN],
    categories: [RESTAURANT],
    memberships: [],
    expenses,
    media: [],
    unsentCount: 0,
  };
}

function contextIn(currency: string, locale = "en-US"): ExpenseFormContext {
  return { currency, locale, participantIds: [ANA.id, BEN.id, CHLOE.id] };
}

/** A new expense of Ana for the three active participants, with some fields changed. */
function form(overrides: Partial<ExpenseFormState> = {}, currency = "EUR"): ExpenseFormState {
  return { ...newExpenseState(viewIn(currency), TODAY), title: "Dinner", amount: "100", ...overrides };
}

/** The message of each failing field, by its path, as the form shows them. */
function errors(state: ExpenseFormState, context = contextIn("EUR")): Record<string, string> {
  const result = expenseFormSchema(keys, context).safeParse(state);

  return result.success
    ? {}
    : Object.fromEntries(result.error.issues.map((issue) => [issue.path.join("."), issue.message]));
}

function parsed(
  state: ExpenseFormState,
  context = contextIn("EUR"),
): ReturnType<ReturnType<typeof expenseFormSchema>["parse"]> {
  return expenseFormSchema(keys, context).parse(state);
}

function previewOf(state: ExpenseFormState, context = contextIn("EUR")): Record<string, number> | undefined {
  const { shares } = previewShares(state, context);

  return shares === undefined ? undefined : Object.fromEntries(shares);
}

describe("a new expense", () => {
  test("is paid by me, for every active participant, split evenly, today", () => {
    const state = newExpenseState(viewIn("EUR"), TODAY);

    expect(state).toMatchObject({
      type: "expense",
      date: TODAY,
      payerId: ANA.id,
      splitMethod: "even",
      concerned: [ANA.id, BEN.id, CHLOE.id],
      categoryId: null,
    });
  });

  test("names neither a payer nor a recipient for a user who is none of the participants", () => {
    const view = viewIn("EUR");
    const state = newExpenseState({ ...view, group: { ...view.group, participantId: null } }, TODAY);

    expect(state).toMatchObject({ payerId: "", payers: [], recipientId: "" });
    expect(state.concerned).toEqual([ANA.id, BEN.id, CHLOE.id]);
  });

  test("does not offer archived participants", () => {
    expect(offeredParticipants(viewIn("EUR")).map(({ name }) => name)).toEqual(["Ana", "Ben", "Chloé"]);
  });

  test("keeps the archived participants that an edited expense names", () => {
    const expense = expenseOf(1, { shares: [{ participantId: DAN.id, shareMinor: 9000 }] });

    expect(offeredParticipants(viewIn("EUR"), expense).map(({ name }) => name)).toEqual(["Ana", "Ben", "Chloé", "Dan"]);
  });
});

describe("split methods", () => {
  test("splits evenly, the remainder to the largest remainders", () => {
    expect(previewOf(form())).toEqual({ [ANA.id]: 3334, [BEN.id]: 3333, [CHLOE.id]: 3333 });
    const state = form({ categoryId: RESTAURANT.id, description: " Harbor " });

    expect(parsed(state)).toEqual({
      entityId: state.entityId,
      expense: {
        type: "expense",
        title: "Dinner",
        description: "Harbor",
        date: TODAY,
        amountMinor: 10_000,
        currencyCode: "EUR",
        splitMethod: "even",
        categoryId: RESTAURANT.id,
        payers: [{ participantId: ANA.id, amountMinor: 10_000 }],
        shares: [{ participantId: ANA.id }, { participantId: BEN.id }, { participantId: CHLOE.id }],
      },
    });
  });

  test("splits by shares, by integer weights", () => {
    const state = form({ splitMethod: "shares", weights: { [ANA.id]: "2", [BEN.id]: "1", [CHLOE.id]: "1" } });

    expect(previewOf(state)).toEqual({ [ANA.id]: 5000, [BEN.id]: 2500, [CHLOE.id]: 2500 });
    expect(parsed(state).expense.shares).toEqual([
      { participantId: ANA.id, weight: 2 },
      { participantId: BEN.id, weight: 1 },
      { participantId: CHLOE.id, weight: 1 },
    ]);
  });

  test("refuses a weight that is not a whole number within its bounds", () => {
    const state = form({ splitMethod: "shares", weights: { [ANA.id]: "1.5", [BEN.id]: "0", [CHLOE.id]: "1001" } });

    expect(errors(state)).toEqual({
      [`weights.${ANA.id}`]: 'expenseForm.errors.weight {"min":1,"max":1000}',
      [`weights.${BEN.id}`]: 'expenseForm.errors.weight {"min":1,"max":1000}',
      [`weights.${CHLOE.id}`]: 'expenseForm.errors.weight {"min":1,"max":1000}',
    });
  });

  test("splits by amounts, which sum to the total", () => {
    const state = form({
      splitMethod: "amounts",
      concerned: [ANA.id, BEN.id],
      shareAmounts: { [ANA.id]: "60", [BEN.id]: "40.00", [CHLOE.id]: "999" },
    });

    expect(previewOf(state)).toEqual({ [ANA.id]: 6000, [BEN.id]: 4000 });
    expect(parsed(state).expense.shares).toEqual([
      { participantId: ANA.id, amountMinor: 6000 },
      { participantId: BEN.id, amountMinor: 4000 },
    ]);
  });

  test.each([
    ["60", "30", "expenseForm.errors.amountsShort", "€10.00"],
    ["60", "50.01", "expenseForm.errors.amountsOver", "€10.01"],
  ])("tells what amounts of %s and %s leave to split", (ana, ben, key, amount) => {
    const state = form({
      splitMethod: "amounts",
      concerned: [ANA.id, BEN.id],
      shareAmounts: { [ANA.id]: ana, [BEN.id]: ben },
    });

    expect(previewShares(state, contextIn("EUR")).issues).toEqual([{ path: "shares", key, params: { amount } }]);
    expect(errors(state)).toEqual({ shares: `${key} ${JSON.stringify({ amount })}` });
  });

  test("splits by percentages, which sum to a hundred", () => {
    const state = form({
      splitMethod: "percentages",
      percentages: { [ANA.id]: "50", [BEN.id]: "33.33", [CHLOE.id]: "16.67" },
    });

    expect(previewOf(state)).toEqual({ [ANA.id]: 5000, [BEN.id]: 3333, [CHLOE.id]: 1667 });
    expect(parsed(state).expense.shares).toEqual([
      { participantId: ANA.id, basisPoints: 5000 },
      { participantId: BEN.id, basisPoints: 3333 },
      { participantId: CHLOE.id, basisPoints: 1667 },
    ]);
  });

  test.each([
    ["50", "25", "expenseForm.errors.percentagesShort", "25%"],
    ["50", "50.5", "expenseForm.errors.percentagesOver", "0.5%"],
  ])("tells what percentages of %s and %s leave to split", (ana, ben, key, amount) => {
    const state = form({
      splitMethod: "percentages",
      concerned: [ANA.id, BEN.id],
      percentages: { [ANA.id]: ana, [BEN.id]: ben },
    });

    expect(errors(state)).toEqual({ shares: `${key} ${JSON.stringify({ amount })}` });
  });

  test("refuses a percentage with more than two decimals", () => {
    const state = form({ splitMethod: "percentages", concerned: [ANA.id], percentages: { [ANA.id]: "99.999" } });

    expect(Object.keys(errors(state))).toEqual([`percentages.${ANA.id}`]);
  });

  test("asks for at least one participant concerned", () => {
    expect(errors(form({ concerned: [] }))).toEqual({ concerned: "expenseForm.errors.noneConcerned" });
  });

  test("leaves out a participant concerned whom the form does not offer", () => {
    expect(parsed(form({ concerned: [BEN.id, DAN.id] })).expense.shares).toEqual([{ participantId: BEN.id }]);
  });
});

describe("payers", () => {
  test("takes several payers, each who paid more than zero", () => {
    const state = form({
      severalPayers: true,
      payers: [ANA.id, BEN.id, CHLOE.id],
      payerAmounts: { [ANA.id]: "70", [BEN.id]: "30", [CHLOE.id]: "" },
    });

    expect(parsed(state).expense.payers).toEqual([
      { participantId: ANA.id, amountMinor: 7000 },
      { participantId: BEN.id, amountMinor: 3000 },
    ]);
  });

  test.each([
    ["70", "20", 'expenseForm.errors.payersShort {"amount":"€10.00"}'],
    ["70", "40", 'expenseForm.errors.payersOver {"amount":"€10.00"}'],
  ])("tells what payers of %s and %s miss", (ana, ben, message) => {
    expect(
      errors(form({ severalPayers: true, payers: [ANA.id, BEN.id], payerAmounts: { [ANA.id]: ana, [BEN.id]: ben } })),
    ).toEqual({
      payers: message,
    });
  });

  test("leaves out what a participant no longer checked paid", () => {
    const state = form({
      severalPayers: true,
      payers: [ANA.id],
      payerAmounts: { [ANA.id]: "100", [BEN.id]: "30" },
    });

    expect(parsed(state).expense.payers).toEqual([{ participantId: ANA.id, amountMinor: 10_000 }]);
  });

  test("shows the shares while the payers do not pay the whole amount yet", () => {
    const state = form({ severalPayers: true, payers: [ANA.id], payerAmounts: { [ANA.id]: "60" } });
    const preview = previewShares(state, contextIn("EUR"));

    expect(preview.shares?.get(BEN.id)).toBe(3333);
    expect(preview.issues).toMatchObject([{ path: "payers", key: "expenseForm.errors.payersShort" }]);
  });

  test("asks for what at least one participant paid", () => {
    expect(errors(form({ severalPayers: true, payers: [ANA.id], payerAmounts: { [ANA.id]: "0" } }))).toEqual({
      payers: "expenseForm.errors.noPayer",
    });
  });
});

describe("amounts in the minor units of the currency", () => {
  test.each([
    ["JPY", "1500", 1500],
    ["EUR", "15.5", 1550],
    ["KWD", "1.505", 1505],
  ])("reads an amount in %s", (currency, amount, amountMinor) => {
    expect(parsed(form({ amount }, currency), contextIn(currency)).expense).toMatchObject({
      amountMinor,
      currencyCode: currency,
      payers: [{ participantId: ANA.id, amountMinor }],
    });
  });

  test.each([
    ["JPY", "15.5"],
    ["EUR", "15.555"],
    ["KWD", "1.5055"],
  ])("refuses more decimals than %s has", (currency, amount) => {
    expect(Object.keys(errors(form({ amount }, currency), contextIn(currency)))).toEqual(["amount"]);
  });

  test("reads the amounts in the locale", () => {
    const state = form({
      amount: "1 000,50",
      splitMethod: "amounts",
      concerned: [ANA.id, BEN.id],
      shareAmounts: { [ANA.id]: "500,25", [BEN.id]: "500,25" },
    });

    expect(parsed(state, contextIn("EUR", "fr-FR")).expense).toMatchObject({ amountMinor: 100_050 });
  });

  test.each([
    ["", "expenseForm.errors.required"],
    ["abc", 'expenseForm.errors.amount {"example":"42.10"}'],
    ["0", "expenseForm.errors.amountZero"],
    ["10000000001", 'expenseForm.errors.amountTooLarge {"max":"€10,000,000,000.00"}'],
  ])("refuses the amount %j", (amount, message) => {
    expect(errors(form({ amount }))).toEqual({ amount: message });
  });
});

describe("fields", () => {
  test("asks for a title and a date", () => {
    expect(errors(form({ title: "  ", date: "" }))).toEqual({
      title: "expenseForm.errors.required",
      date: "expenseForm.errors.date",
    });
  });

  test("turns an empty description into none", () => {
    expect(parsed(form({ description: "  " })).expense.description).toBeNull();
  });
});

describe("reimbursement", () => {
  test("has one payer, who pays it all, and one recipient, without category", () => {
    const state = form({ type: "reimbursement", payerId: BEN.id, recipientId: ANA.id, categoryId: RESTAURANT.id });

    expect(parsed(state).expense).toMatchObject({
      type: "reimbursement",
      splitMethod: "even",
      categoryId: null,
      payers: [{ participantId: BEN.id, amountMinor: 10_000 }],
      shares: [{ participantId: ANA.id }],
    });
  });

  test("goes to someone other than who pays it", () => {
    expect(errors(form({ type: "reimbursement", payerId: BEN.id, recipientId: BEN.id }))).toEqual({
      recipientId: "expenseForm.errors.sameRecipient",
    });
  });
});

describe("editing and duplicating", () => {
  const expense = expenseOf(1, {
    title: "Hotel",
    amountMinor: 12_345,
    splitMethod: "percentages",
    payers: [
      { participantId: ANA.id, amountMinor: 10_000 },
      { participantId: DAN.id, amountMinor: 2345 },
    ],
    shares: [
      { participantId: BEN.id, shareMinor: 6173, basisPoints: 5000 },
      { participantId: DAN.id, shareMinor: 6172, basisPoints: 5000 },
    ],
  });

  test("fills the form of an edit with the expense, under its identifier, archived participants included", () => {
    const state = editedExpenseState(viewIn("EUR", [expense]), expense, "fr-FR");

    expect(state).toMatchObject({
      entityId: expense.id,
      title: "Hotel",
      amount: "123,45",
      date: expense.date,
      severalPayers: true,
      payers: [ANA.id, DAN.id],
      payerAmounts: { [ANA.id]: "100,00", [DAN.id]: "23,45" },
      splitMethod: "percentages",
      concerned: [BEN.id, DAN.id],
      percentages: { [BEN.id]: "50,00", [DAN.id]: "50,00" },
    });

    const context = { ...contextIn("EUR", "fr-FR"), participantIds: [ANA.id, BEN.id, CHLOE.id, DAN.id] };
    expect(parsed(state, context).expense).toMatchObject({ amountMinor: 12_345, payers: expense.payers });
  });

  test("copies an expense into a new one, dated today, without archived participants", () => {
    const state = duplicatedExpenseState(viewIn("EUR", [expense]), expense, "en-US", TODAY);

    expect(state.entityId).not.toBe(expense.id);
    expect(state).toMatchObject({
      date: TODAY,
      payerAmounts: { [ANA.id]: "100.00" },
      concerned: [BEN.id],
    });
  });

  test("leaves the payer of a copy to choose when an archived participant paid it", () => {
    const paidByDan = expenseOf(2, { payers: [{ participantId: DAN.id, amountMinor: 9000 }] });

    expect(duplicatedExpenseState(viewIn("EUR"), paidByDan, "en-US", TODAY)).toMatchObject({
      payerId: "",
      payers: [],
    });
  });

  test("leaves the recipient of a copied reimbursement to choose when an archived participant received it", () => {
    const toDan = { ...reimbursementOf(2, 500), shares: [{ participantId: DAN.id, shareMinor: 500 }] };

    expect(duplicatedExpenseState(viewIn("EUR"), toDan, "en-US", TODAY).recipientId).toBe("");
  });

  test("does not open the form on a split method that this version does not know", () => {
    const later = expenseOf(2, { splitMethod: "later" as Expense["splitMethod"] });

    expect(knowsSplitMethod(later)).toBe(false);
    expect(() => editedExpenseState(viewIn("EUR"), later, "en-US")).toThrow(Error);
  });
});
