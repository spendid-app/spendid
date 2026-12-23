import { compareText } from "../../utils/compare";
import { CHANGE_ENTITIES } from "@spendid/shared";
import type { Executor } from "../../db/schema";
import type { ActivityEntry } from "../../models/activity";
import type { KnownValues } from "../../models/client-version";
import type { Group, GroupSummary } from "../../models/groups";
import { readMemberBalances } from "../../repositories/balances";
import { readNewestLogRows } from "../../repositories/change-log-reads";
import { readFirstActiveParticipants, readTotalsSpent } from "../../repositories/group-summaries";
import type { RankedParticipant } from "../../repositories/group-summaries";
import { nameEntries } from "../activity/activity-naming";

/** Group to summarize, as the account sees it. */
type SummarizedGroup = Pick<Group, "id" | "participantId">;

/** Finds the summary of a group of the page whose summaries were read. */
export type GroupSummaryOf = (group: SummarizedGroup) => GroupSummary;

/**
 * Reads the newest entry of the activity of each of some groups, as the activity route writes it.
 *
 * Three queries whatever the number of groups: the newest row of each log of a kind the app knows, then the actors
 * and names of these rows.
 *
 * @param known - Values that the app that reads knows.
 * @returns The entry of each group that has one, by group.
 */
async function readLatestActivities(
  executor: Executor,
  groupIds: readonly string[],
  known: KnownValues,
): Promise<Map<string, ActivityEntry>> {
  const rows = await readNewestLogRows(executor, groupIds, CHANGE_ENTITIES.filter(known.entity));

  return new Map((await nameEntries(executor, rows)).map(({ row, entry }) => [row.groupId, entry]));
}

function firstParticipantsByGroup(participants: readonly RankedParticipant[]): Map<string, RankedParticipant[]> {
  return new Map(
    Array.from(
      Map.groupBy(participants, (participant) => participant.groupId),
      ([groupId, groupParticipants]) => [
        groupId,
        groupParticipants.toSorted((first, second) => compareText(first.id, second.id)),
      ],
    ),
  );
}

/**
 * Reads the summary of each group of a page of the list of an account.
 *
 * A fixed number of queries whatever the number of groups: the balance of the participant of the account, summed from
 * the same movements as the balances of a group, the totals spent, the first active participants, and the newest entry
 * of each activity. A member who is none of the participants has no balance. Amounts are aggregated in SQL and exact
 * beyond 2^53; no expense is loaded.
 *
 * @param groups - Groups of the page, as the account, a member of each, sees them.
 * @param known - Values that the app that reads knows: the newest entry is the newest of a kind it knows.
 * @returns The finder of the summary of each of these groups.
 */
export async function readGroupSummaries(
  executor: Executor,
  userId: string,
  groups: readonly SummarizedGroup[],
  known: KnownValues,
): Promise<GroupSummaryOf> {
  const groupIds = groups.map((group) => group.id);
  const balances = new Map(
    (await readMemberBalances(executor, userId, groupIds)).map((balance) => [balance.groupId, balance.amount]),
  );
  const totals = new Map((await readTotalsSpent(executor, groupIds)).map((total) => [total.groupId, total.totalMinor]));
  const participants = firstParticipantsByGroup(await readFirstActiveParticipants(executor, groupIds));
  const latest = await readLatestActivities(executor, groupIds, known);

  return function summaryOf({ id: groupId, participantId }: SummarizedGroup): GroupSummary {
    const groupParticipants = participants.get(groupId) ?? [];

    return {
      balanceMinor: participantId === null ? null : (balances.get(groupId) ?? 0n).toString(),
      totalSpentMinor: (totals.get(groupId) ?? 0n).toString(),
      activeParticipantCount: groupParticipants[0]?.activeCount ?? 0,
      activeParticipants: groupParticipants.map(({ id, name }) => ({ id, name })),
      latestActivity: latest.get(groupId) ?? null,
    };
  };
}
