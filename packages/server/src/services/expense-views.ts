import { isoTime } from "../utils/time";
import type { SplitMethod } from "@spendid/shared";
import type { Expense, Share, StoredPayer, StoredShare } from "../models/expenses";
import type { StoredExpense } from "../repositories/expense-reads";
import { compareByParticipant } from "../utils/participant-ids";

/** Field of a share that holds the input entered for it. */
type ShareInputField = keyof Pick<Share, "weight" | "basisPoints" | "inputAmountMinor">;

/** Field of a share that holds the input entered for it, by split method; an even split has none. */
const SHARE_INPUT_FIELDS: Readonly<Record<SplitMethod, ShareInputField | undefined>> = {
  even: undefined,
  shares: "weight",
  percentages: "basisPoints",
  amounts: "inputAmountMinor",
};

function toPayer(payer: StoredPayer): Expense["payers"][number] {
  return { participantId: payer.participantId, amountMinor: payer.amount };
}

function toShare(splitMethod: SplitMethod, share: StoredShare): Share {
  const inputField = SHARE_INPUT_FIELDS[splitMethod];

  return {
    participantId: share.participantId,
    shareMinor: share.amount,
    ...(inputField === undefined ? {} : { [inputField]: share.input }),
  };
}

/**
 * Builds an expense as the clients read it from the version the server stores.
 *
 * Payers and shares come in the order of their participants' identifiers, as `core` sorts the shares it computes.
 *
 * @param expenseId - Identifier of the expense.
 * @param stored - Stored version of the expense, live.
 * @returns The expense, with the input entered for each share under the field of its split method.
 */
export function toExpense(expenseId: string, stored: StoredExpense): Expense {
  return {
    id: expenseId,
    type: stored.type,
    title: stored.title,
    description: stored.description,
    date: stored.date,
    amountMinor: stored.amountMinor,
    splitMethod: stored.splitMethod,
    categoryId: stored.categoryId,
    payers: stored.payers.toSorted(compareByParticipant).map(toPayer),
    shares: stored.shares.toSorted(compareByParticipant).map((share) => toShare(stored.splitMethod, share)),
    rev: stored.rev,
    createdBy: stored.createdBy,
    createdAt: isoTime(stored.createdAt),
    updatedAt: isoTime(stored.updatedAt),
  };
}
