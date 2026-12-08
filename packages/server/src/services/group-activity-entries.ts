import type { Executor } from "../db/schema";
import type { ActivityEntry, ActivityParticipant } from "../models/activity";
import { readMembershipRowsOfGroups } from "../repositories/change-log-reads";
import type { GroupLoggedChange, MembershipLogRow } from "../repositories/change-log-reads";
import { readParticipantNamesOfGroups } from "../repositories/participant-reads";
import type { GroupActivityParticipant } from "../repositories/participant-reads";
import { actorIdsOf, actorParticipantFinder } from "./activity-actors";
import { namedParticipantIdsOf, readEntry, toActivityEntry } from "./activity-entries";
import type { ReadEntry } from "./activity-entries";

/** Entry of the activity of one group among several. */
export type GroupActivityEntry<Row extends GroupLoggedChange = GroupLoggedChange> = {
  /** Log row the entry was written from. */
  readonly row: Row;
  readonly entry: ActivityEntry;
};

/** Entry of one group among several, read but not yet named. */
type GroupReadEntry<Row extends GroupLoggedChange> = {
  readonly row: Row;
  readonly read: ReadEntry;
};

/**
 * Reads the summary of each row and finds the participant of its actor among the `membership` rows of its group.
 *
 * @param rows - Rows of several groups.
 * @param membershipRows - `membership` rows of the actors of these rows, in their groups.
 */
function readGroupEntries<Row extends GroupLoggedChange>(
  rows: readonly Row[],
  membershipRows: readonly MembershipLogRow[],
): GroupReadEntry<Row>[] {
  const actorFinders = new Map(
    Array.from(
      Map.groupBy(membershipRows, (row) => row.groupId),
      ([groupId, groupRows]) => [groupId, actorParticipantFinder(groupRows)],
    ),
  );
  const noActor = actorParticipantFinder([]);

  return rows.flatMap((row) =>
    readEntry(row, actorFinders.get(row.groupId) ?? noActor).map((read) => ({
      row,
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
          groupParticipants.map(({ id, name }) => [
            id,
            {
              id,
              name,
            },
          ]),
        ),
      ],
    ),
  );
}

/**
 * Writes the activity entries of rows of several group logs, as the activity of a group writes them.
 *
 * Two queries whatever the number of rows and groups: the `membership` rows of their actors, and the names of the
 * participants they name. A membership row whose summary names no participant is left out, as in the activity.
 *
 * @param rows - Rows of several groups, in any order.
 * @returns The entry of each row, in the order of the rows.
 */
export async function nameGroupEntries<Row extends GroupLoggedChange>(
  executor: Executor,
  rows: readonly Row[],
): Promise<GroupActivityEntry<Row>[]> {
  const groupIds = [...new Set(rows.map((row) => row.groupId))];
  const membershipRows = await readMembershipRowsOfGroups(executor, groupIds, actorIdsOf(rows));
  const entries = readGroupEntries(rows, membershipRows);
  const named = await readParticipantNamesOfGroups(
    executor,
    groupIds,
    namedParticipantIdsOf(entries.map((entry) => entry.read)),
  );
  const participants = participantsByGroup(named);

  return entries.map(({ row, read }) => ({
    row,
    entry: toActivityEntry(read, participants.get(row.groupId) ?? new Map()),
  }));
}
