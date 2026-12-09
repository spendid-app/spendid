import type { ParticipantBalance } from "@spendid/core";
import { aggregateAsText, parseAggregate } from "../db/dialect/aggregate";
import type { Executor } from "../db/schema";

/** Balance of the participant of an account in one group. */
export type MemberBalance = {
  readonly groupId: string;
  readonly amount: bigint;
};

/** Table of the movements of an expense: what its payers paid, what its shares owe. */
type MovementTable = "expense_payers" | "expense_shares";

/**
 * Selects the amount of each payer, or of each share, of the live expenses of a group, with the participant it names.
 *
 * Shares are selected negated, so that the sum of the two kinds is the balance of a participant.
 */
function groupMovements(executor: Executor, table: MovementTable, groupId: string) {
  const query = executor
    .selectFrom(table)
    .innerJoin("expenses", (join) =>
      join.onRef("expenses.id", "=", `${table}.expense_id`).onRef("expenses.group_id", "=", `${table}.group_id`),
    )
    .where("expenses.group_id", "=", groupId)
    .where("expenses.deleted_at", "is", null);

  return query.select((eb) => [
    `${table}.participant_id as participant_id`,
    (table === "expense_shares" ? eb.neg(`${table}.amount`) : eb.ref(`${table}.amount`)).as("amount"),
  ]);
}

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
  const paid = groupMovements(executor, "expense_payers", groupId);
  const owed = groupMovements(executor, "expense_shares", groupId);
  const rows = await executor
    .selectFrom(paid.unionAll(owed).as("movements"))
    .select((eb) => ["participant_id", aggregateAsText(eb.fn.sum("amount")).as("balance")])
    .groupBy("participant_id")
    .execute();

  return rows.map((row) => ({ participantId: row.participant_id, amount: parseAggregate(row.balance) }));
}

/**
 * Reads, by one SQL aggregate, the balance of the participant of an account in each of some groups.
 *
 * It sums the same movements as {@link readParticipantBalances}, every payer adding its amount and every share
 * subtracting its own over the expenses that are not deleted, for the participant that the membership of the account
 * links in each group only. The reads start from the memberships of the account, so that only the payers and shares of
 * its participants reach the expenses, whatever the number of the other participants. The sum per group is exact beyond
 * 2^53 on both databases. No expense is loaded.
 *
 * @param userId - Account whose participants are read.
 * @param groupIds - Groups the account is a member of.
 * @returns The balance of each group where the participant of the account pays or owes in a live expense, in no
 *   order.
 */
export async function readMemberBalances(
  executor: Executor,
  userId: string,
  groupIds: readonly string[],
): Promise<MemberBalance[]> {
  if (groupIds.length === 0) {
    return [];
  }

  const paid = executor
    .selectFrom("memberships")
    .innerJoin("expense_payers", (join) =>
      join
        .onRef("expense_payers.group_id", "=", "memberships.group_id")
        .onRef("expense_payers.participant_id", "=", "memberships.participant_id"),
    )
    .innerJoin("expenses", (join) =>
      join
        .onRef("expenses.id", "=", "expense_payers.expense_id")
        .onRef("expenses.group_id", "=", "expense_payers.group_id"),
    )
    .select(["memberships.group_id as group_id", "expense_payers.amount as amount"])
    .where("memberships.user_id", "=", userId)
    .where("memberships.group_id", "in", groupIds)
    .where("expenses.deleted_at", "is", null);
  const owed = executor
    .selectFrom("memberships")
    .innerJoin("expense_shares", (join) =>
      join
        .onRef("expense_shares.group_id", "=", "memberships.group_id")
        .onRef("expense_shares.participant_id", "=", "memberships.participant_id"),
    )
    .innerJoin("expenses", (join) =>
      join
        .onRef("expenses.id", "=", "expense_shares.expense_id")
        .onRef("expenses.group_id", "=", "expense_shares.group_id"),
    )
    .select((eb) => ["memberships.group_id as group_id", eb.neg("expense_shares.amount").as("amount")])
    .where("memberships.user_id", "=", userId)
    .where("memberships.group_id", "in", groupIds)
    .where("expenses.deleted_at", "is", null);
  const rows = await executor
    .selectFrom(paid.unionAll(owed).as("movements"))
    .select((eb) => ["group_id", aggregateAsText(eb.fn.sum("amount")).as("balance")])
    .groupBy("group_id")
    .execute();

  return rows.map((row) => ({ groupId: row.group_id, amount: parseAggregate(row.balance) }));
}
