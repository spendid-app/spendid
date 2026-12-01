import type { Executor } from "../db/schema";

/** Who pays whom back in a reimbursement. */
export type ReimbursedPair = {
  readonly payerId: string;
  readonly payeeId: string;
};

/**
 * Finds the newest live reimbursement between two participants that a group created after a number of its log.
 *
 * A reimbursement was created after that number when its log holds no row at or before it: its first row, the one of
 * its creation, comes later.
 *
 * @param groupId - Group of the reimbursements.
 * @param pair - Payer and payee of the reimbursement.
 * @param afterSeq - Number of the log after which a creation counts.
 * @returns The identifier of the reimbursement, or `undefined` when the group created none since.
 */
export async function findReimbursementCreatedAfter(
  executor: Executor,
  groupId: string,
  pair: ReimbursedPair,
  afterSeq: number,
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
    .where("expenses.type", "=", "reimbursement")
    .where("expenses.deleted_at", "is", null)
    .where("expense_payers.participant_id", "=", pair.payerId)
    .where("expense_shares.participant_id", "=", pair.payeeId)
    .where((eb) =>
      eb.not(
        eb.exists(
          eb
            .selectFrom("change_log")
            .select("change_log.seq")
            .whereRef("change_log.group_id", "=", "expenses.group_id")
            .where("change_log.entity", "=", "expense")
            .whereRef("change_log.entity_id", "=", "expenses.id")
            .where("change_log.seq", "<=", afterSeq),
        ),
      ),
    )
    .orderBy("expenses.created_at", "desc")
    .orderBy("expenses.id", "desc")
    .executeTakeFirst();

  return row?.id;
}
