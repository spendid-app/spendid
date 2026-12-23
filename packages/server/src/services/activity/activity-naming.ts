import { isoTime } from "../../utils/time";
import { z } from "@hono/zod-openapi";
import type { Executor } from "../../db/schema";
import type { ActivityEntry, ActivityParticipant } from "../../models/activity";
import { readMembershipRowsOfGroups } from "../../repositories/change-log-reads";
import type { GroupLoggedChange, LoggedChange, MembershipLogRow } from "../../repositories/change-log-reads";
import { readParticipantNamesOfGroups } from "../../repositories/participant-reads";
import type { GroupActivityParticipant } from "../../repositories/participant-reads";
import { createLogger } from "../../utils/logger";
import { listIfPresent } from "../../utils/sequence";
import { parseLogSummary } from "../groups/log-entries";

const log = createLogger("sync");

/** Summary of a `membership` row: every one names the participant of its account. */
const membershipSummarySchema = z.object({ participantId: z.string() }).loose();

/** Fields of a summary that name a participant: of a membership, and the payer and payee of a reimbursement. */
const PARTICIPANT_SUMMARY_FIELDS = ["participantId", "payerId", "payeeId"] as const;

/** Field of a summary that names several participants: the payers of an expense, in its order. */
const PARTICIPANT_LIST_SUMMARY_FIELD = "payerIds";

/** Participant an account was linked to, from one `membership` row of the log on. */
type ParticipantLink = {
  readonly seq: number;
  readonly participantId: string;
  /** Whether the account is a member from the row on: `false` from the row of its leaving or removal. */
  readonly member: boolean;
};

/** Finds the participant of the account behind an entry of the log, `undefined` for a job. */
type ActorParticipantOf = (entry: LoggedChange) => string | undefined;

/** Entry of the log with its summary read, and the participants it names. */
type ReadEntry = {
  readonly entry: LoggedChange;
  /** Entity of the entry; the participant of the account for a membership. */
  readonly entityId: string;
  readonly summary: Record<string, unknown>;
  readonly actorId: string | undefined;
  readonly namedIds: readonly string[];
};

/** Entry of the activity of one group among several. */
type GroupActivityEntry<Row extends GroupLoggedChange> = {
  /** Log row the entry was written from. */
  readonly row: Row;
  readonly entry: ActivityEntry;
};

/** Entry of one group among several, read but not yet named. */
type GroupReadEntry<Row extends GroupLoggedChange> = {
  readonly row: Row;
  readonly read: ReadEntry;
};

function toLink(row: MembershipLogRow): ParticipantLink | undefined {
  const summary = membershipSummarySchema.safeParse(JSON.parse(row.summary));

  return summary.success
    ? { seq: row.seq, participantId: summary.data.participantId, member: row.op === "upsert" }
    : undefined;
}

/**
 * Picks the participant an account was linked to at the time of an entry.
 *
 * The last link written up to the entry counts while the account was a member then, the row of its leaving included.
 * An account that was not a member yet, or no longer, writes only the rows that a join writes before its membership:
 * the creation of a group, or of the participant it joins with. Such an entry takes the next link of the account.
 *
 * @param links - Links of the account, in the order of their numbers.
 */
function linkAt(links: readonly ParticipantLink[], seq: number): string | undefined {
  const current = links.findLast((link) => link.seq <= seq);

  if (current !== undefined && (current.member || current.seq === seq)) {
    return current.participantId;
  }

  return (links.find((link) => link.seq > seq) ?? current)?.participantId;
}

/** Lists the accounts behind some entries of a log, jobs left out, each once. */
function actorIdsOf(entries: readonly LoggedChange[]): string[] {
  return [...new Set(entries.flatMap((entry) => listIfPresent(entry.actorUserId)))];
}

/**
 * Finds the participant linked to each account behind entries of a group log, from its `membership` rows.
 *
 * @param rows - Every `membership` row of the group log of the accounts behind the entries, in the order of their
 *   numbers.
 * @returns The finder of the participant of the actor of an entry of the group.
 */
function actorParticipantFinder(rows: readonly MembershipLogRow[]): ActorParticipantOf {
  const linksByAccount = new Map(
    Array.from(
      Map.groupBy(rows, (row) => row.userId),
      ([userId, accountRows]) => [userId, accountRows.flatMap((row) => toLink(row) ?? [])],
    ),
  );

  return function actorParticipantOf(entry: LoggedChange): string | undefined {
    if (entry.actorUserId === null) {
      return undefined;
    }

    return linkAt(linksByAccount.get(entry.actorUserId) ?? [], entry.seq);
  };
}

/** Lists the identifiers of a list of a summary, without an item that is not one; none for a value that is no list. */
function identifiersOf(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

/**
 * Lists the participants an entry names, each once.
 *
 * Those of the single fields of its summary come first, then the payers of an expense in their order, then the
 * participant of a participant entry.
 */
function namedParticipantIds(entry: LoggedChange, summary: Record<string, unknown>): string[] {
  const fromFields = PARTICIPANT_SUMMARY_FIELDS.flatMap((field) => {
    const value = summary[field];

    return typeof value === "string" ? [value] : [];
  });

  return [
    ...new Set([
      ...fromFields,
      ...identifiersOf(summary[PARTICIPANT_LIST_SUMMARY_FIELD]),
      ...(entry.entity === "participant" ? [entry.entityId] : []),
    ]),
  ];
}

/**
 * Names the entity of an entry without an account.
 *
 * A membership is named by the participant of its account, which its summary names.
 *
 * @returns The identifier, or `undefined` for a membership whose summary names no participant.
 */
function entityIdOf(entry: LoggedChange, summary: Record<string, unknown>): string | undefined {
  if (entry.entity !== "membership") {
    return entry.entityId;
  }

  const participantId = summary["participantId"];

  return typeof participantId === "string" ? participantId : undefined;
}

/**
 * Reads the summary of a log row and finds the participants it names.
 *
 * @param actorParticipantOf - Finder of the participant of the actor of an entry of the same group.
 * @returns The entry, or none for a membership whose summary names no participant, which the activity leaves out.
 */
function readEntry(entry: LoggedChange, actorParticipantOf: ActorParticipantOf): ReadEntry[] {
  const summary = parseLogSummary(entry.summary);
  const entityId = entityIdOf(entry, summary);

  if (entityId === undefined) {
    log.warning(`The membership entry ${entry.seq} of a group log names no participant: the activity leaves it out.`);

    return [];
  }

  return [
    { entry, entityId, summary, actorId: actorParticipantOf(entry), namedIds: namedParticipantIds(entry, summary) },
  ];
}

/**
 * Reads the summary of each row and finds the participant of its actor among the `membership` rows of its group.
 *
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

  return rows.flatMap((row) => readEntry(row, actorFinders.get(row.groupId) ?? noActor).map((read) => ({ row, read })));
}

/** Lists the participants that some entries name, their actors included, each once. */
function namedParticipantIdsOf(entries: readonly ReadEntry[]): string[] {
  return [
    ...new Set(entries.flatMap((read) => [...(read.actorId === undefined ? [] : [read.actorId]), ...read.namedIds])),
  ];
}

function participantsByGroup(
  participants: readonly GroupActivityParticipant[],
): Map<string, Map<string, ActivityParticipant>> {
  return new Map(
    Array.from(
      Map.groupBy(participants, (participant) => participant.groupId),
      ([groupId, groupParticipants]) => [groupId, new Map(groupParticipants.map(({ id, name }) => [id, { id, name }]))],
    ),
  );
}

/**
 * Writes an entry of the activity, naming its participants as they stand now.
 *
 * @param participants - Participants of the group of the entry, by identifier; one missing is left out.
 */
function toActivityEntry(read: ReadEntry, participants: ReadonlyMap<string, ActivityParticipant>): ActivityEntry {
  return {
    seq: read.entry.seq,
    entity: read.entry.entity,
    entityId: read.entityId,
    op: read.entry.op,
    actor: (read.actorId === undefined ? undefined : participants.get(read.actorId)) ?? null,
    participants: read.namedIds.flatMap((id) => participants.get(id) ?? []),
    summary: read.summary,
    at: isoTime(read.entry.createdAt),
  };
}

/**
 * Writes the activity entries of rows of one or several group logs.
 *
 * Two queries whatever the number of rows and groups: the `membership` rows of their actors, and the names of the
 * participants they name. The actor of a row is the participant its account was linked to in the group of the row,
 * read from the `membership` rows of the log rather than the memberships, so that an account that left the group, or
 * was deleted since, still reads as that participant. A membership row whose summary names no participant is left out.
 *
 * @param rows - Rows of any groups, in any order.
 * @returns The entry of each row that is kept, in the order of the rows.
 */
export async function nameEntries<Row extends GroupLoggedChange>(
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
