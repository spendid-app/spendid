import { computeBalances, computeShares, fromMinorUnits } from "@spendid/core";
import type { Payer, ShareInput } from "@spendid/core";
import type { SplitMethod } from "@spendid/shared";
import type { ExpenseInput, ExpenseParts, StoredShare } from "../models/expenses";
import { rejectCoreRuleErrors } from "./core-rules";

type ShareInputBody = ExpenseInput["shares"][number];

/** Input stored for each participant of an even split, where everyone weighs the same. */
const EVEN_SPLIT_INPUT = 1;

const ENTERED_INPUTS: Readonly<Record<SplitMethod, (share: ShareInputBody) => number | undefined>> = {
  even: () => EVEN_SPLIT_INPUT,
  shares: (share) => share.weight,
  percentages: (share) => share.basisPoints,
  amounts: (share) => share.amountMinor,
};

function toCoreShareInput(share: ShareInputBody, currency: string): ShareInput {
  return {
    participantId: share.participantId,
    ...(share.weight === undefined ? {} : { weight: share.weight }),
    ...(share.basisPoints === undefined ? {} : { basisPoints: share.basisPoints }),
    ...(share.amountMinor === undefined ? {} : { amount: fromMinorUnits(share.amountMinor, currency) }),
  };
}

function enteredInput(method: SplitMethod, share: ShareInputBody | undefined): number {
  const input = share === undefined ? undefined : ENTERED_INPUTS[method](share);

  if (input === undefined) {
    throw new Error(`A share of the ${method} split has no input, although core checked every input.`);
  }

  return input;
}

function splitExpense(expense: ExpenseInput, currency: string): ExpenseParts {
  const total = fromMinorUnits(expense.amountMinor, currency);
  const shares = computeShares(
    total,
    expense.splitMethod,
    expense.shares.map((share) => toCoreShareInput(share, currency)),
  );
  const payers: Payer[] = expense.payers.map((payer) => ({
    participantId: payer.participantId,
    amount: fromMinorUnits(payer.amountMinor, currency),
  }));

  computeBalances(
    [
      {
        type: expense.type,
        total,
        payers,
        shares,
      },
    ],
    currency,
  );

  const inputs = new Map(expense.shares.map((share) => [share.participantId, share]));

  return {
    payers: expense.payers.map((payer) => ({
      participantId: payer.participantId,
      amount: payer.amountMinor,
    })),
    shares: shares.map((share): StoredShare => ({
      participantId: share.participantId,
      input: enteredInput(expense.splitMethod, inputs.get(share.participantId)),
      amount: share.share.amount,
    })),
  };
}

/**
 * Computes the shares of an expense with `core` from the inputs of its split, and checks its payers.
 *
 * The shares come from `computeShares`, whose result is authoritative. The expense with those shares then goes
 * through `computeBalances`, which checks the rules of the payers (each strictly positive, none twice, summing to the
 * total) and the shape of a reimbursement (one payer, one other participant as payee).
 *
 * @param expense - Validated input of the expense, whose currency is the currency of the group.
 * @param currency - ISO 4217 code of the currency of the group.
 * @returns The payers, in the order of the input, and the shares, in the order of their participants' identifiers.
 * @throws {CoreRuleRejection} `invalid_mutation` with the code of the rule of `core` that the inputs break.
 */
export function computeExpenseParts(expense: ExpenseInput, currency: string): ExpenseParts {
  return rejectCoreRuleErrors(() => splitExpense(expense, currency));
}
