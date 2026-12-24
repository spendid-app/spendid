import type { ExpenseInput } from "../../models/expenses";
import type { MutationOf } from "../../models/mutations";
import { readChangeSeq } from "../../repositories/change-log";
import { readExpense } from "../../repositories/expense-reads";
import { findReimbursementCreatedAfter } from "../../repositories/reimbursement-reads";
import type { ReimbursedPair } from "../../repositories/reimbursement-reads";
import type { BatchContext } from "../sync/batch-context";
import { toExpense } from "./expense-views";
import { MutationConflict } from "../sync/mutation-conflicts";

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

  return { payerId: payer.participantId, payeeId: payee.participantId };
}

/**
 * Checks that a new reimbursement does not repeat one that another account created since the client last synced.
 *
 * Two members who record offline the same payment back would otherwise both count it. A live reimbursement from the
 * same payer to the same payee that another account created after the `baseSeq` of the client counts. The
 * reimbursements of the account that sends the batch never count, in the same batch or an earlier one: it knew about
 * them, so another one is a partial repayment recorded on purpose, not a duplicate.
 *
 * @param mutation - `expense.upsert` that creates its expense.
 * @throws {MutationConflict} `possible_duplicate`, holding the newest such reimbursement and the last log number, which
 *   the client sends as `baseSeq` to add its own all the same.
 */
export async function assertNoDuplicateReimbursement(
  batch: BatchContext,
  mutation: MutationOf<"expense.upsert">,
): Promise<void> {
  const pair = reimbursedPair(mutation.expense);

  if (pair === undefined || mutation.baseSeq === undefined) {
    return;
  }

  const duplicateId = await findReimbursementCreatedAfter(batch.trx, batch.groupId, pair, {
    afterSeq: mutation.baseSeq,
    excludedCreatorId: batch.userId,
  });

  if (duplicateId === undefined) {
    return;
  }

  const duplicate = await readExpense(batch.trx, batch.groupId, duplicateId);

  if (duplicate === undefined) {
    throw new Error(`The reimbursement ${duplicateId} of the group ${batch.groupId} vanished under the group lock.`);
  }

  throw new MutationConflict(
    "Another account created a reimbursement between the same participants since the client synced.",
    {
      code: "possible_duplicate",
      rev: null,
      current: toExpense(duplicateId, duplicate),
      seq: await readChangeSeq(batch.trx, batch.groupId),
    },
  );
}
