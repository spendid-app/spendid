import { isoTime } from "../../utils/time";
import { z } from "@hono/zod-openapi";
import type { Executor } from "../../db/schema";
import type { ActivityEntry, ActivityParticipant, ActivityPerson } from "../../models/activity";
import { readMembershipRowsOfGroups } from "../../repositories/change-log-reads";
import type { GroupLoggedChange, LoggedChange, MembershipLogRow } from "../../repositories/change-log-reads";
import { readParticipantNamesOfGroups } from "../../repositories/participant-reads";
import type { GroupActivityParticipant } from "../../repositories/participant-reads";
import { readDisplayNames } from "../../repositories/users";
import { createLogger } from "../../utils/logger";
import { listIfPresent } from "../../utils/sequence";
import { parseLogSummary } from "../groups/log-entries";

const log = createLogger("sync");

/** Summary of a `membership` row: every one says which participant its account is linked to, `null` for none. */
const membershipSummarySchema = z.object({ participantId: z.string().nullable() }).loose();

/** Fields of a summary that name a participant: those of a membership, and the payer and payee of a reimbursement. */
const PARTICIPANT_SUMMARY_FIELDS = ["participantId", "previousParticipantId", "payerId", "payeeId"] as const;

/** Field of a summary that names several participants: the payers of an expense, in its order. */
const PARTICIPANT_LIST_SUMMARY_FIELD = "payerIds";

/** Participant an account was linked to, if any, from one `membership` row of the log on. */
type ParticipantLink = {
  readonly seq: number;
  readonly participantId: string | null;
  /** Whether the account is a member from the row on: `false` from the row of its leaving or removal. */
  readonly member: boolean;
};

/** An account of an entry: the participant it was linked to then, or the account itself when it was linked to none. */
type PersonRef =
  | { readonly kind: "participant"; readonly participantId: string }
  | { readonly kind: "account"; readonly userId: string };

/** Finds who is behind an entry of the log, `undefined` for a job. */
type ActorOf = (entry: LoggedChange) => PersonRef | undefined;

/** Names that the entries of one group are written with, as they stand now. */
type Names = {
  readonly participants: ReadonlyMap<string, ActivityParticipant>;
  /** Display names of the accounts that were linked to no participant, by account. */
  readonly accounts: ReadonlyMap<string, string>;
};

/** Entry of the log with its summary read, and the participants it names. */
type ReadEntry = {
  readonly entry: LoggedChange;
  /** Entity of the entry; the participant of the account for a membership, `null` without one. */
  readonly entityId: string | null;
  readonly summary: Record<string, unknown>;
  readonly actor: PersonRef | undefined;
  /** Account of a membership entry, `undefined` for an entry about anything else. */
  readonly member: PersonRef | undefined;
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

function personRef(userId: string, participantId: string | null): PersonRef {
  return participantId === null ? { kind: "account", userId } : { kind: "participant", participantId };
}

function toLink(row: MembershipLogRow): ParticipantLink | undefined {
  const summary = membershipSummarySchema.safeParse(JSON.parse(row.summary));

  return summary.success
    ? { seq: row.seq, participantId: summary.data.participantId, member: row.op === "upsert" }
    : undefined;
}

/**
 * Picks the link of an account at the time of an entry.
 *
 * The last link written up to the entry counts while the account was a member then, the row of its leaving included.
 * An account that was not a member yet, or no longer, writes only the rows that a join writes before its membership:
 * the creation of a group, or of the participant it joins with. Such an entry takes the next link of the account.
 *
 * @param links - Links of the account, in the order of their numbers.
 */
function linkAt(links: readonly ParticipantLink[], seq: number): ParticipantLink | undefined {
  const current = links.findLast((link) => link.seq <= seq);

  if (current !== undefined && (current.member || current.seq === seq)) {
    return current;
  }

  return links.find((link) => link.seq > seq) ?? current;
}

/** Lists the accounts behind some entries of a log, jobs left out, each once. */
function actorIdsOf(entries: readonly LoggedChange[]): string[] {
  return [...new Set(entries.flatMap((entry) => listIfPresent(entry.actorUserId)))];
}

/**
 * Finds who is behind entries of a group log, from the `membership` rows of their accounts.
 *
 * @param rows - Every `membership` row of the group log of the accounts behind the entries, in the order of their
 *   numbers.
 * @returns The finder of the actor of an entry of the group.
 */
function actorFinder(rows: readonly MembershipLogRow[]): ActorOf {
  const linksByAccount = new Map(
    Array.from(
      Map.groupBy(rows, (row) => row.userId),
      ([userId, accountRows]) => [userId, accountRows.flatMap((row) => toLink(row) ?? [])],
    ),
  );

  return function actorOf(entry: LoggedChange): PersonRef | undefined {
    if (entry.actorUserId === null) {
      return undefined;
    }

    const link = linkAt(linksByAccount.get(entry.actorUserId) ?? [], entry.seq);

    return link === undefined ? undefined : personRef(entry.actorUserId, link.participantId);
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
 * Names the entity of an entry without an account, and the member that a membership is about.
 *
 * A membership is named by the participant of its account, which its summary names.
 *
 * @returns Both, or `undefined` for a membership whose summary does not say which participant its account has.
 */
function subjectOf(
  entry: LoggedChange,
  summary: Record<string, unknown>,
): Pick<ReadEntry, "entityId" | "member"> | undefined {
  if (entry.entity !== "membership") {
    return { entityId: entry.entityId, member: undefined };
  }

  const read = membershipSummarySchema.safeParse(summary);

  if (!read.success) {
    return undefined;
  }

  const { participantId } = read.data;

  return { entityId: participantId, member: personRef(entry.entityId, participantId) };
}

/**
 * Reads the summary of a log row and finds the participants it names.
 *
 * @param actorOf - Finder of the actor of an entry of the same group.
 * @returns The entry, or none for a membership whose summary lacks its participant, which the activity leaves out.
 */
function readEntry(entry: LoggedChange, actorOf: ActorOf): ReadEntry[] {
  const summary = parseLogSummary(entry.summary);
  const subject = subjectOf(entry, summary);

  if (subject === undefined) {
    log.warning(`The membership entry ${entry.seq} of a group log lacks its participant: the activity leaves it out.`);

    return [];
  }

  return [{ entry, ...subject, summary, actor: actorOf(entry), namedIds: namedParticipantIds(entry, summary) }];
}

/**
 * Reads the summary of each row and finds its actor among the `membership` rows of its group.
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
      ([groupId, groupRows]) => [groupId, actorFinder(groupRows)],
    ),
  );
  const noActor = actorFinder([]);

  return rows.flatMap((row) => readEntry(row, actorFinders.get(row.groupId) ?? noActor).map((read) => ({ row, read })));
}

/** Lists the actor and the member of each of some entries, those who have one. */
function peopleOf(entries: readonly ReadEntry[]): PersonRef[] {
  return entries.flatMap(({ actor, member }) => [actor, member].filter((person) => person !== undefined));
}

/** Lists the participants that some entries name, their actors included, each once. */
function namedParticipantIdsOf(entries: readonly ReadEntry[]): string[] {
  const people = peopleOf(entries).flatMap((person) => (person.kind === "participant" ? [person.participantId] : []));

  return [...new Set([...people, ...entries.flatMap((read) => read.namedIds)])];
}

/** Lists the accounts linked to no participant that some entries name, each once. */
function namedAccountIdsOf(entries: readonly ReadEntry[]): string[] {
  return [...new Set(peopleOf(entries).flatMap((person) => (person.kind === "account" ? [person.userId] : [])))];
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

/** Names someone as they stand now, `null` for no one and for a participant or an account deleted since. */
function nameOf(person: PersonRef | undefined, names: Names): ActivityPerson | null {
  if (person === undefined) {
    return null;
  }

  if (person.kind === "participant") {
    return names.participants.get(person.participantId) ?? null;
  }

  const name = names.accounts.get(person.userId);

  return name === undefined ? null : { id: null, name };
}

/** Whether another account than that of the membership of an entry wrote it; the entity of the row is that account. */
function isBySomeoneElse({ entity, entityId, actorUserId }: LoggedChange): boolean {
  return entity === "membership" && actorUserId !== null && actorUserId !== entityId;
}

/**
 * Writes an entry of the activity, naming its participants as they stand now.
 *
 * @param names - Names of the participants of the group of the entry, and of the accounts; one missing is left out.
 */
function toActivityEntry(read: ReadEntry, names: Names): ActivityEntry {
  return {
    seq: read.entry.seq,
    entity: read.entry.entity,
    entityId: read.entityId,
    op: read.entry.op,
    actor: nameOf(read.actor, names),
    member: nameOf(read.member, names),
    bySomeoneElse: isBySomeoneElse(read.entry),
    participants: read.namedIds.flatMap((id) => names.participants.get(id) ?? []),
    summary: read.summary,
    at: isoTime(read.entry.createdAt),
  };
}

/**
 * Writes the activity entries of rows of one or several group logs.
 *
 * Three queries at most, whatever the number of rows and groups: the `membership` rows of their actors, the names of
 * the participants they name, and those of the accounts linked to no participant. The actor of a row is the participant
 * its account was linked to then, read from the `membership` rows of the log rather than the memberships, so that an
 * account that left the group, or was deleted since, still reads as that participant. An account linked to none then
 * reads under its display name, until it is deleted. A membership row whose summary lacks its participant is left out.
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
  const reads = entries.map((entry) => entry.read);
  const participants = participantsByGroup(
    await readParticipantNamesOfGroups(executor, groupIds, namedParticipantIdsOf(reads)),
  );
  const accounts = await readDisplayNames(executor, namedAccountIdsOf(reads));

  return entries.map(({ row, read }) => ({
    row,
    entry: toActivityEntry(read, { participants: participants.get(row.groupId) ?? new Map(), accounts }),
  }));
}
