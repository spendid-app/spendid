import { CHANGE_ENTITIES } from "@spendid/shared";
import type { Executor } from "../db/schema";
import type { ActivityEntry, ActivityParticipant } from "../models/activity";
import type { KnownValues } from "../models/client-version";
import type { GroupSummary } from "../models/groups";
import { readMemberBalances } from "../repositories/balances";
import { readMembershipRowsOfGroups, readNewestLogRows } from "../repositories/change-log-reads";
import type { GroupLoggedChange, MembershipLogRow } from "../repositories/change-log-reads";
import { readFirstActiveParticipants, readTotalsSpent } from "../repositories/group-summaries";
import type { RankedParticipant } from "../repositories/group-summaries";
import { readParticipantNamesOfGroups } from "../repositories/participant-reads";
import type { GroupActivityParticipant } from "../repositories/participant-reads";
import { actorIdsOf, actorParticipantFinder } from "./activity-actors";
import { namedParticipantIdsOf, readEntry, toActivityEntry } from "./activity-entries";
import type { ReadEntry } from "./activity-entries";

/** Finds the summary of a group of the page whose summaries were read. */
export type GroupSummaryOf = (groupId: string) => GroupSummary;

/** Entry of the activity of one group among several, read but not yet named. */
type GroupReadEntry = {
  readonly groupId: string;
  readonly read: ReadEntry;
};

/**
 * Reads the summary of each row and finds the participant of its actor among the `membership` rows of its group.
 *
 * @param rows - Rows of several groups, at most one per group.
 * @param membershipRows - `membership` rows of the actors of these rows, in their groups.
 */
function readGroupEntries(
  rows: readonly GroupLoggedChange[],
  membershipRows: readonly MembershipLogRow[],
): GroupReadEntry[] {
  const membershipRowsByGroup = Map.groupBy(membershipRows, (row) => row.groupId);

  return rows.flatMap((row) =>
    readEntry(row, actorParticipantFinder(membershipRowsByGroup.get(row.groupId) ?? [])).map((read) => ({
      groupId: row.groupId,
      read,
    })),
  );
}

function participantsByGroup(
  participants: readonly GroupActivityParticipant[],
): Map<string, Map<string, ActivityParticipant>> {
  return new Map(
    Array.from(
      Map.groupBy(participants, (participant) => participant.groupId),
      ([groupId, groupParticipants]) => [
        groupId,
        new Map(
          groupParticipants.map(({ id, name, anonymized }) => [
            id,
            {
              id,
              name,
              anonymized,
            },
          ]),
        ),
      ],
    ),
  );
}

/**
 * Reads the newest entry of the activity of each of some groups, as the activity route writes it.
 *
 * Three queries whatever the number of groups: the newest row of each log of a kind the app knows, the `membership`
 * rows of their actors, and the names of the participants they name.
 *
 * @param groupIds - Groups whose activity is read.
 * @param known - Values that the app that reads knows.
 * @returns The entry of each group that has one, by group.
 */
async function readLatestActivities(
  executor: Executor,
  groupIds: readonly string[],
  known: KnownValues,
): Promise<Map<string, ActivityEntry>> {
  const rows = await readNewestLogRows(executor, groupIds, CHANGE_ENTITIES.filter(known.entity));
  const membershipRows = await readMembershipRowsOfGroups(
    executor,
    rows.map((row) => row.groupId),
    actorIdsOf(rows),
  );
  const entries = readGroupEntries(rows, membershipRows);
  const named = await readParticipantNamesOfGroups(
    executor,
    entries.map((entry) => entry.groupId),
    namedParticipantIdsOf(entries.map((entry) => entry.read)),
  );
  const participants = participantsByGroup(named);

  return new Map(
    entries.map(({ groupId, read }) => [groupId, toActivityEntry(read, participants.get(groupId) ?? new Map())]),
  );
}

function firstParticipantsByGroup(participants: readonly RankedParticipant[]): Map<string, RankedParticipant[]> {
  return new Map(
    Array.from(
      Map.groupBy(participants, (participant) => participant.groupId),
      ([groupId, groupParticipants]) => [
        groupId,
        groupParticipants.toSorted((first, second) => (first.id < second.id ? -1 : 1)),
      ],
    ),
  );
}

/**
 * Reads the summary of each group of a page of the list of an account.
 *
 * A fixed number of queries whatever the number of groups: the balance of the participant of the account, summed from
 * the same movements as the balances of a group, the totals spent, the first active participants, and the newest entry
 * of each activity. Amounts are aggregated in SQL and exact beyond 2^53; no expense is loaded.
 *
 * @param userId - Account whose groups are summarized.
 * @param groupIds - Groups of the page, of which the account is a member.
 * @param known - Values that the app that reads knows: the newest entry is the newest of a kind it knows.
 * @returns The finder of the summary of each of these groups.
 */
export async function readGroupSummaries(
  executor: Executor,
  userId: string,
  groupIds: readonly string[],
  known: KnownValues,
): Promise<GroupSummaryOf> {
  const balances = new Map(
    (await readMemberBalances(executor, userId, groupIds)).map((balance) => [balance.groupId, balance.amount]),
  );
  const totals = new Map((await readTotalsSpent(executor, groupIds)).map((total) => [total.groupId, total.totalMinor]));
  const participants = firstParticipantsByGroup(await readFirstActiveParticipants(executor, groupIds));
  const latest = await readLatestActivities(executor, groupIds, known);

  return function summaryOf(groupId: string): GroupSummary {
    const groupParticipants = participants.get(groupId) ?? [];

    return {
      balanceMinor: (balances.get(groupId) ?? 0n).toString(),
      totalSpentMinor: (totals.get(groupId) ?? 0n).toString(),
      activeParticipantCount: groupParticipants[0]?.activeCount ?? 0,
      activeParticipants: groupParticipants.map(({ id, name }) => ({
        id,
        name,
      })),
      latestActivity: latest.get(groupId) ?? null,
    };
  };
}
