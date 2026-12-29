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
 * Sums the movements of each participant over all the expenses of a group, deleted ones included, with their number.
 *
 * It names no expense, so that both databases answer it from the index by participant alone, which holds the amounts.
 */
function allMovements(executor: Executor, table: MovementTable, groupId: string) {
  return executor
    .selectFrom(table)
    .select((eb) => {
      const total = eb.fn.sum<number>("amount");

      return [
        "participant_id",
        (table === "expense_shares" ? eb.neg(total) : total).as("amount"),
        eb.fn.countAll<number>().as("movements"),
      ];
    })
    .where("group_id", "=", groupId)
    .groupBy("participant_id");
}

/**
 * Selects each payer, or each share, of the deleted expenses of a group, to take back out of {@link allMovements}.
 *
 * It is not grouped by participant: SQLite would then read every payer or share of the group in the order of the
 * index by participant, rather than find those of the deleted expenses by their key.
 */
function deletedMovements(executor: Executor, table: MovementTable, groupId: string) {
  const deletedExpenses = executor
    .selectFrom("expenses")
    .select("id")
    .where("group_id", "=", groupId)
    .where("deleted_at", "is not", null);

  return executor
    .selectFrom(table)
    .select((eb) => [
      "participant_id",
      (table === "expense_shares" ? eb.ref("amount") : eb.neg("amount")).as("amount"),
      eb.neg(eb.lit(1)).as("movements"),
    ])
    .where("group_id", "=", groupId)
    .where("expense_id", "in", deletedExpenses);
}

/**
 * Builds the query of {@link readParticipantBalances}.
 *
 * Joining each payer and share to its expense, to leave out the deleted ones, takes SQLite seconds on a large group.
 * The query sums every expense from the indexes instead, then takes the deleted ones, usually few, back out. The
 * number of movements left tells a participant whose balance is zero from one who is only in deleted expenses.
 */
export function participantBalancesQuery(executor: Executor, groupId: string) {
  const movements = allMovements(executor, "expense_payers", groupId)
    .unionAll(allMovements(executor, "expense_shares", groupId))
    .unionAll(deletedMovements(executor, "expense_payers", groupId))
    .unionAll(deletedMovements(executor, "expense_shares", groupId));

  return executor
    .selectFrom(movements.as("movements"))
    .select((eb) => ["participant_id", aggregateAsText(eb.fn.sum("amount")).as("balance")])
    .groupBy("participant_id")
    .having((eb) => eb.fn.sum("movements.movements"), ">", 0);
}

/**
 * Reads the balance of each participant of the live expenses of a group, by one SQL aggregate.
 *
 * Every payer adds its amount and every share subtracts its own, over the expenses that are not deleted; the sum per
 * participant is selected with {@link aggregateAsText} and read with {@link parseAggregate}, exact beyond 2^53 on both
 * databases. No expense is loaded.
 *
 * @returns One balance per participant who pays or owes in a live expense, zeros included, in no order.
 */
export async function readParticipantBalances(executor: Executor, groupId: string): Promise<ParticipantBalance[]> {
  const rows = await participantBalancesQuery(executor, groupId).execute();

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
