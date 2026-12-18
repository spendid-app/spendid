import type { ExpenseInput, Share } from "@spendid/client";
import {
  computeBalances,
  computeShares,
  fromMinorUnits,
  type ParticipantShare,
  type Payer,
  type ShareInput,
} from "@spendid/core";

type ShareInputBody = ExpenseInput["shares"][number];

function toCoreShareInput(share: ShareInputBody, currency: string): ShareInput {
  return {
    participantId: share.participantId,
    ...(share.weight === undefined ? {} : { weight: share.weight }),
    ...(share.basisPoints === undefined ? {} : { basisPoints: share.basisPoints }),
    ...(share.amountMinor === undefined ? {} : { amount: fromMinorUnits(share.amountMinor, currency) }),
  };
}

/** A computed share, with the input of its split method that the server returns with it: none for an even split. */
function shareWithInput(
  method: ExpenseInput["splitMethod"],
  computed: ParticipantShare,
  input: ShareInputBody | undefined,
): Share {
  const share: Share = { participantId: computed.participantId, shareMinor: computed.share.amount };

  if (method === "shares" && input?.weight !== undefined) {
    share.weight = input.weight;
  } else if (method === "percentages" && input?.basisPoints !== undefined) {
    share.basisPoints = input.basisPoints;
  } else if (method === "amounts" && input?.amountMinor !== undefined) {
    share.inputAmountMinor = input.amountMinor;
  }

  return share;
}

/**
 * Computes the shares of an expense with `core`, as the server does, whatever its payers.
 *
 * @returns The shares, sorted by participant identifier, each with the input of its split method.
 * @throws {SplitError} The split breaks a rule; its `code` names it.
 * @throws {MoneyError} An amount is out of range or the currency is unknown.
 */
export function computeSplitShares(expense: ExpenseInput): Share[] {
  const currency = expense.currencyCode;
  const shares = computeShares(
    fromMinorUnits(expense.amountMinor, currency),
    expense.splitMethod,
    expense.shares.map((share) => toCoreShareInput(share, currency)),
  );
  const inputs = new Map(expense.shares.map((share) => [share.participantId, share]));

  return shares.map((share) => shareWithInput(expense.splitMethod, share, inputs.get(share.participantId)));
}

/**
 * Computes the shares of an expense with `core`, as the server does, and checks its payers.
 *
 * The server computes the shares it stores from the same inputs, so these are what it will return; they are shown
 * until it does.
 *
 * @param expense - The expense, with its amounts in minor units of its currency.
 * @returns The shares, sorted by participant identifier, each with the input of its split method.
 * @throws {SplitError} The split breaks a rule; its `code` names it.
 * @throws {BalanceError} The payers break a rule (sum, duplicates, the shape of a reimbursement).
 * @throws {MoneyError} An amount is out of range or the currency is unknown.
 */
export function computeExpenseShares(expense: ExpenseInput): Share[] {
  const currency = expense.currencyCode;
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

  computeBalances([{ type: expense.type, total, payers, shares }], currency);

  const inputs = new Map(expense.shares.map((share) => [share.participantId, share]));

  return shares.map((share) => shareWithInput(expense.splitMethod, share, inputs.get(share.participantId)));
}
