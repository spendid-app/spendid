import { GROUP_SUMMARY_PARTICIPANT_NAMES } from "@spendid/shared";
import type { ExpenseType } from "@spendid/shared";
import { aggregateAsText, parseAggregate } from "../db/dialect/aggregate";
import type { Executor } from "../db/schema";

/** Kind of expense that moves money between participants without being spent. */
const REIMBURSEMENT_TYPE = "reimbursement" satisfies ExpenseType;

/** Total spent in one group. */
export type GroupTotal = {
  readonly groupId: string;
  readonly totalMinor: bigint;
};

/** Active participant of one group among several, with the number of the active participants of its group. */
export type RankedParticipant = {
  readonly groupId: string;
  readonly id: string;
  readonly name: string;
  /** Number of the active participants of the group. */
  readonly activeCount: number;
};

/**
 * Sums, in one SQL aggregate, the amounts of the live expenses of some groups, reimbursements left out.
 *
 * The sum is selected with {@link aggregateAsText} and read with {@link parseAggregate}, exact beyond 2^53 on both
 * databases. No expense is loaded.
 *
 * @param groupIds - Groups whose expenses are summed.
 * @returns The total of each group that has a live expense, in no order.
 */
export async function readTotalsSpent(executor: Executor, groupIds: readonly string[]): Promise<GroupTotal[]> {
  if (groupIds.length === 0) {
    return [];
  }

  const rows = await executor
    .selectFrom("expenses")
    .select((eb) => ["group_id", aggregateAsText(eb.fn.sum("amount")).as("total")])
    .where("group_id", "in", groupIds)
    .where("deleted_at", "is", null)
    .where("type", "<>", REIMBURSEMENT_TYPE)
    .groupBy("group_id")
    .execute();

  return rows.map((row) => ({
    groupId: row.group_id,
    totalMinor: parseAggregate(row.total),
  }));
}

/**
 * Reads the first active participants of each of some groups, in the order of their identifiers, and their number.
 *
 * At most {@link GROUP_SUMMARY_PARTICIPANT_NAMES} participants per group, read in one query through the index of the
 * names of the active participants.
 *
 * @param groupIds - Groups whose participants are read.
 * @returns The participants, each with the number of the active participants of its group, in no order; a group
 *   without an active participant has none.
 */
export async function readFirstActiveParticipants(
  executor: Executor,
  groupIds: readonly string[],
): Promise<RankedParticipant[]> {
  if (groupIds.length === 0) {
    return [];
  }

  const ranked = executor
    .selectFrom("participants")
    .select((eb) => [
      "group_id",
      "id",
      "name",
      eb.fn
        .countAll()
        .over((over) => over.partitionBy("group_id"))
        .as("active_count"),
      eb.fn
        .agg<number>("row_number")
        .over((over) => over.partitionBy("group_id").orderBy("id"))
        .as("position"),
    ])
    .where("group_id", "in", groupIds)
    .where("archived", "=", false);
  const rows = await executor
    .selectFrom(ranked.as("ranked"))
    .select(["group_id", "id", "name", "active_count"])
    .where("position", "<=", GROUP_SUMMARY_PARTICIPANT_NAMES)
    .execute();

  return rows.map((row) => ({
    groupId: row.group_id,
    id: row.id,
    name: row.name,
    activeCount: Number(row.active_count),
  }));
}
