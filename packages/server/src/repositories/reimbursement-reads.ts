import type { ExpenseType } from "@spendid/shared";
import type { ExpressionBuilder, SelectQueryBuilder } from "kysely";
import type { Database, Executor } from "../db/schema";

/** Kind of expense that moves money between participants without being spent. */
export const REIMBURSEMENT_TYPE = "reimbursement" satisfies ExpenseType;

/** Who pays whom back in a reimbursement. */
export type ReimbursedPair = {
  readonly payerId: string;
  readonly payeeId: string;
};

/** Reimbursements that a search for a possible duplicate looks at. */
export type DuplicateSearch = {
  /** Number of the log after which a creation counts. */
  readonly afterSeq: number;
  /** Account whose own reimbursements do not count: it knew about them when it sent the new one. */
  readonly excludedCreatorId: string;
};

/** Log rows of the expense of the outer query. */
function logRowsOfExpense(
  eb: ExpressionBuilder<Database, "expenses">,
): SelectQueryBuilder<Database, "change_log" | "expenses", object> {
  return eb
    .selectFrom("change_log")
    .whereRef("change_log.group_id", "=", "expenses.group_id")
    .where("change_log.entity", "=", "expense")
    .whereRef("change_log.entity_id", "=", "expenses.id");
}

/**
 * Finds the newest live reimbursement between two participants that another account created after a number of the log.
 *
 * A reimbursement was created after that number when its log holds no row at or before it: its first row, the one of
 * its creation, comes later. The newest is the one whose first row comes last, which orders the reimbursements of one
 * batch too, although they share their creation time. A reimbursement created without an account, by a job, counts.
 *
 * @param groupId - Group of the reimbursements.
 * @param pair - Payer and payee of the reimbursement.
 * @param search - Number of the log after which a creation counts, and the account whose own creations do not.
 * @returns The identifier of the reimbursement, or `undefined` when no other account created one since.
 */
export async function findReimbursementCreatedAfter(
  executor: Executor,
  groupId: string,
  pair: ReimbursedPair,
  search: DuplicateSearch,
): Promise<string | undefined> {
  const row = await executor
    .selectFrom("expenses")
    .innerJoin("expense_payers", (join) =>
      join
        .onRef("expense_payers.expense_id", "=", "expenses.id")
        .onRef("expense_payers.group_id", "=", "expenses.group_id"),
    )
    .innerJoin("expense_shares", (join) =>
      join
        .onRef("expense_shares.expense_id", "=", "expenses.id")
        .onRef("expense_shares.group_id", "=", "expenses.group_id"),
    )
    .select("expenses.id")
    .where("expenses.group_id", "=", groupId)
    .where("expenses.type", "=", REIMBURSEMENT_TYPE)
    .where("expenses.deleted_at", "is", null)
    .where("expense_payers.participant_id", "=", pair.payerId)
    .where("expense_shares.participant_id", "=", pair.payeeId)
    .where((eb) =>
      eb.or([eb("expenses.created_by", "is", null), eb("expenses.created_by", "!=", search.excludedCreatorId)]),
    )
    .where((eb) =>
      eb.not(eb.exists(logRowsOfExpense(eb).select("change_log.seq").where("change_log.seq", "<=", search.afterSeq))),
    )
    .orderBy((eb) => logRowsOfExpense(eb).select((log) => log.fn.min("change_log.seq").as("first_seq")), "desc")
    .limit(1)
    .executeTakeFirst();

  return row?.id;
}
