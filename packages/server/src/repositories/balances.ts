import type { ParticipantBalance } from "@spendid/core";
import { aggregateAsText, parseAggregate } from "../db/dialect/aggregate";
import type { Executor } from "../db/schema";

/**
 * Reads the balance of each participant of the live expenses of a group, by one SQL aggregate.
 *
 * Every payer adds its amount and every share subtracts its own, over the expenses that are not deleted; the sum per
 * participant is selected with {@link aggregateAsText} and read with {@link parseAggregate}, exact beyond 2^53 on both
 * databases. No expense is loaded.
 *
 * @param groupId - Group whose balances are read.
 * @returns One balance per participant who pays or owes in a live expense, zeros included, in no order.
 */
export async function readParticipantBalances(executor: Executor, groupId: string): Promise<ParticipantBalance[]> {
  const paid = executor
    .selectFrom("expense_payers")
    .innerJoin("expenses", (join) =>
      join
        .onRef("expenses.id", "=", "expense_payers.expense_id")
        .onRef("expenses.group_id", "=", "expense_payers.group_id"),
    )
    .select(["expense_payers.participant_id as participant_id", "expense_payers.amount as amount"])
    .where("expenses.group_id", "=", groupId)
    .where("expenses.deleted_at", "is", null);
  const owed = executor
    .selectFrom("expense_shares")
    .innerJoin("expenses", (join) =>
      join
        .onRef("expenses.id", "=", "expense_shares.expense_id")
        .onRef("expenses.group_id", "=", "expense_shares.group_id"),
    )
    .select((eb) => ["expense_shares.participant_id as participant_id", eb.neg("expense_shares.amount").as("amount")])
    .where("expenses.group_id", "=", groupId)
    .where("expenses.deleted_at", "is", null);
  const rows = await executor
    .selectFrom(paid.unionAll(owed).as("movements"))
    .select((eb) => ["participant_id", aggregateAsText(eb.fn.sum("amount")).as("balance")])
    .groupBy("participant_id")
    .execute();

  return rows.map((row) => ({
    participantId: row.participant_id,
    amount: parseAggregate(row.balance),
  }));
}
