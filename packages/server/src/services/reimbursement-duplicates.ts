import type { ExpenseInput } from "../models/expenses";
import type { MutationOf } from "../models/mutations";
import { readExpense } from "../repositories/expense-reads";
import { findReimbursementCreatedAfter } from "../repositories/reimbursement-reads";
import type { ReimbursedPair } from "../repositories/reimbursement-reads";
import type { BatchContext } from "./batch-context";
import { toExpense } from "./expense-views";
import { MutationConflict } from "./mutation-conflicts";

/**
 * Reads who pays whom back in a reimbursement: its only payer and its only payee.
 *
 * @returns The pair, or `undefined` for an expense, or a reimbursement of another shape, which `core` rejects later.
 */
function reimbursedPair(expense: ExpenseInput): ReimbursedPair | undefined {
  const [payer, ...otherPayers] = expense.payers;
  const [payee, ...otherPayees] = expense.shares;

  if (expense.type !== "reimbursement" || payer === undefined || payee === undefined) {
    return undefined;
  }

  if (otherPayers.length > 0 || otherPayees.length > 0) {
    return undefined;
  }

  return {
    payerId: payer.participantId,
    payeeId: payee.participantId,
  };
}

/**
 * Checks that a new reimbursement does not repeat one created since the client last synchronized.
 *
 * Two members who record offline the same payment back would otherwise both count it. Any live reimbursement from the
 * same payer to the same payee that the group created after the `baseSeq` of the client counts, even one created
 * earlier in the same batch.
 *
 * @param batch - Batch of the mutation, whose transaction holds the group lock.
 * @param mutation - `expense.upsert` that creates its expense.
 * @throws {MutationConflict} `possible_duplicate`, holding the newest such reimbursement.
 */
export async function assertNoDuplicateReimbursement(
  batch: BatchContext,
  mutation: MutationOf<"expense.upsert">,
): Promise<void> {
  const pair = reimbursedPair(mutation.expense);

  if (pair === undefined || mutation.baseSeq === undefined) {
    return;
  }

  const duplicateId = await findReimbursementCreatedAfter(batch.trx, batch.groupId, pair, mutation.baseSeq);

  if (duplicateId === undefined) {
    return;
  }

  const duplicate = await readExpense(batch.trx, batch.groupId, duplicateId);

  if (duplicate === undefined) {
    throw new Error(`The reimbursement ${duplicateId} of the group ${batch.groupId} vanished under the group lock.`);
  }

  throw new MutationConflict(
    "Another reimbursement between the same participants was created since the client synced.",
    {
      code: "possible_duplicate",
      rev: null,
      current: toExpense(duplicateId, duplicate),
    },
  );
}
