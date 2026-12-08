import type { SelectQueryBuilder } from "kysely";
import type { Database, Executor } from "../db/schema";
import type { ActivityParticipant } from "../models/activity";
import type { Participant } from "../models/participants";
import type { IdRange } from "../models/snapshot";
import { nameKey } from "../utils/names";

/** Whether a participant can be claimed: archived, or already linked to an account. */
export type ParticipantClaimState = {
  readonly archived: boolean;
  readonly linked: boolean;
};

/**
 * Lists the participants of a group that an account joining it may claim: active and linked to no account.
 *
 * @param groupId - Group whose participants are read.
 * @returns The participants, in the order of their names.
 */
export async function listClaimableParticipants(executor: Executor, groupId: string): Promise<Participant[]> {
  const rows = await executor
    .selectFrom("participants")
    .select(["id", "name", "archived", "anonymized", "rev"])
    .where("group_id", "=", groupId)
    .where("archived", "=", false)
    .where((eb) =>
      eb.not(
        eb.exists(
          eb
            .selectFrom("memberships")
            .select("memberships.user_id")
            .whereRef("memberships.participant_id", "=", "participants.id")
            .whereRef("memberships.group_id", "=", "participants.group_id"),
        ),
      ),
    )
    .orderBy("name_key")
    .execute();

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    archived: row.archived,
    anonymized: row.anonymized,
    linked: false,
    rev: row.rev,
  }));
}

/**
 * Reads whether a participant of a group is archived or linked to an account.
 *
 * @param groupId - Group of the participant.
 * @param participantId - Participant to read.
 * @returns Its state, or `undefined` when the group has no such participant.
 */
export async function readClaimState(
  executor: Executor,
  groupId: string,
  participantId: string,
): Promise<ParticipantClaimState | undefined> {
  const row = await executor
    .selectFrom("participants")
    .leftJoin("memberships", (join) =>
      join
        .onRef("memberships.participant_id", "=", "participants.id")
        .onRef("memberships.group_id", "=", "participants.group_id"),
    )
    .select(["participants.archived", "memberships.user_id"])
    .where("participants.group_id", "=", groupId)
    .where("participants.id", "=", participantId)
    .executeTakeFirst();

  if (row === undefined) {
    return undefined;
  }

  return {
    archived: row.archived,
    linked: row.user_id !== null,
  };
}

/**
 * Counts the participants of a group, archived ones included.
 *
 * @param groupId - Group whose participants are counted.
 */
export async function countParticipants(executor: Executor, groupId: string): Promise<number> {
  const row = await executor
    .selectFrom("participants")
    .select(({ fn }) => fn.countAll<number>().as("count"))
    .where("group_id", "=", groupId)
    .executeTakeFirstOrThrow();

  return row.count;
}

/**
 * Tells whether an active participant of a group already has a name, case-insensitive.
 *
 * @param groupId - Group to look in.
 * @param name - Name to look for, already trimmed.
 * @param exceptId - Participant left out of the search, the one being renamed or reactivated.
 */
export async function isParticipantNameTaken(
  executor: Executor,
  groupId: string,
  name: string,
  exceptId?: string,
): Promise<boolean> {
  let query = executor
    .selectFrom("participants")
    .select("id")
    .where("group_id", "=", groupId)
    .where("name_key", "=", nameKey(name))
    .where("archived", "=", false);

  if (exceptId !== undefined) {
    query = query.where("id", "!=", exceptId);
  }

  return (await query.executeTakeFirst()) !== undefined;
}

/** Row of a participant with the account linked to it, if any. */
type LinkedParticipantRow = Omit<Participant, "linked"> & {
  readonly user_id: string | null;
};

function selectLinkedParticipants(
  executor: Executor,
  groupId: string,
): SelectQueryBuilder<Database, "participants" | "memberships", LinkedParticipantRow> {
  return executor
    .selectFrom("participants")
    .leftJoin("memberships", (join) =>
      join
        .onRef("memberships.participant_id", "=", "participants.id")
        .onRef("memberships.group_id", "=", "participants.group_id"),
    )
    .select([
      "participants.id",
      "participants.name",
      "participants.archived",
      "participants.anonymized",
      "participants.rev",
      "memberships.user_id",
    ])
    .where("participants.group_id", "=", groupId);
}

function toParticipant(row: LinkedParticipantRow): Participant {
  return {
    id: row.id,
    name: row.name,
    archived: row.archived,
    anonymized: row.anonymized,
    linked: row.user_id !== null,
    rev: row.rev,
  };
}

/**
 * Lists the participants of a group, archived and anonymized ones included, with whether an account is linked.
 *
 * @param groupId - Group whose participants are read.
 * @returns The participants, in the order of their names.
 */
export async function listParticipants(executor: Executor, groupId: string): Promise<Participant[]> {
  const rows = await selectLinkedParticipants(executor, groupId)
    .orderBy("participants.name_key")
    .orderBy("participants.id")
    .execute();

  return rows.map(toParticipant);
}

/**
 * Reads a participant of a group as the clients read it, with whether an account is linked.
 *
 * @param groupId - Group of the participant.
 * @param participantId - Participant to read.
 * @returns The participant, or `undefined` when the group has no such participant.
 */
export async function findParticipant(
  executor: Executor,
  groupId: string,
  participantId: string,
): Promise<Participant | undefined> {
  const row = await selectLinkedParticipants(executor, groupId)
    .where("participants.id", "=", participantId)
    .executeTakeFirst();

  return row === undefined ? undefined : toParticipant(row);
}

/**
 * Reads participants of a group as the clients read them, with whether an account is linked to each.
 *
 * @param groupId - Group of the participants.
 * @param participantIds - Participants to read.
 * @returns The participants the group has, in no order; one it lacks is left out.
 */
export async function findParticipants(
  executor: Executor,
  groupId: string,
  participantIds: readonly string[],
): Promise<Participant[]> {
  if (participantIds.length === 0) {
    return [];
  }

  const rows = await selectLinkedParticipants(executor, groupId)
    .where("participants.id", "in", participantIds)
    .execute();

  return rows.map(toParticipant);
}

/**
 * Reads participants of a group in the order of their identifiers, after one of them.
 *
 * @param groupId - Group whose participants are read, archived and anonymized ones included.
 * @param range - Identifier after which they start, and how many to read at most.
 * @returns The participants, with whether an account is linked to each.
 */
export async function listParticipantsAfter(
  executor: Executor,
  groupId: string,
  range: IdRange,
): Promise<Participant[]> {
  let query = selectLinkedParticipants(executor, groupId);

  if (range.after !== undefined) {
    query = query.where("participants.id", ">", range.after);
  }

  const rows = await query.orderBy("participants.id").limit(range.limit).execute();

  return rows.map(toParticipant);
}

/** What a change of a participant reads of its current state. */
export type StoredParticipant = {
  readonly name: string;
  readonly archived: boolean;
  readonly anonymized: boolean;
  readonly rev: number;
};

/**
 * Reads the current state of a participant of a group.
 *
 * @param groupId - Group of the participant.
 * @param participantId - Participant to read.
 * @returns Its state, or `undefined` when the group has no such participant.
 */
export async function readParticipant(
  executor: Executor,
  groupId: string,
  participantId: string,
): Promise<StoredParticipant | undefined> {
  return await executor
    .selectFrom("participants")
    .select(["name", "archived", "anonymized", "rev"])
    .where("group_id", "=", groupId)
    .where("id", "=", participantId)
    .executeTakeFirst();
}

/**
 * Tells whether an expense, deleted or not, or a member's account still references a participant.
 *
 * A payer, a share or a membership keeps a reference to the participant that its deletion would break.
 *
 * @param groupId - Group of the participant.
 * @param participantId - Participant to check.
 */
export async function isParticipantInUse(executor: Executor, groupId: string, participantId: string): Promise<boolean> {
  const row = await executor
    .selectNoFrom((eb) =>
      eb
        .or(
          (["expense_payers", "expense_shares", "memberships"] as const).map((table) =>
            eb.exists(
              eb
                .selectFrom(table)
                .select("participant_id")
                .where("group_id", "=", groupId)
                .where("participant_id", "=", participantId),
            ),
          ),
        )
        .as("used"),
    )
    .executeTakeFirstOrThrow();

  return Boolean(row.used);
}

/**
 * Reads whether each of some participants of a group is archived.
 *
 * @param groupId - Group of the participants.
 * @param participantIds - Participants to read.
 * @returns Whether each participant found is archived, by identifier; a participant the group lacks is left out.
 */
export async function readArchivedStates(
  executor: Executor,
  groupId: string,
  participantIds: readonly string[],
): Promise<Map<string, boolean>> {
  if (participantIds.length === 0) {
    return new Map();
  }

  const rows = await executor
    .selectFrom("participants")
    .select(["id", "archived"])
    .where("group_id", "=", groupId)
    .where("id", "in", participantIds)
    .execute();

  return new Map(rows.map((row) => [row.id, row.archived]));
}

/** Participant of one group among several, as the activity names it. */
export type GroupActivityParticipant = ActivityParticipant & {
  readonly groupId: string;
};

/**
 * Reads the name of some participants of a group, and whether each is anonymized.
 *
 * @param groupId - Group of the participants.
 * @param participantIds - Participants to read.
 * @returns The participants the group has, archived and anonymized ones included, in no order; one it lacks is left
 *   out.
 */
export async function readParticipantNames(
  executor: Executor,
  groupId: string,
  participantIds: readonly string[],
): Promise<ActivityParticipant[]> {
  const participants = await readParticipantNamesOfGroups(executor, [groupId], participantIds);

  return participants.map(({ id, name, anonymized }) => ({
    id,
    name,
    anonymized,
  }));
}

/**
 * Reads the name of some participants of some groups, and whether each is anonymized, through the primary key.
 *
 * @param groupIds - Groups of the participants.
 * @param participantIds - Participants to read, of any of these groups.
 * @returns Each participant of one of these groups whose identifier is listed, archived and anonymized ones included,
 *   with its group, in no order.
 */
export async function readParticipantNamesOfGroups(
  executor: Executor,
  groupIds: readonly string[],
  participantIds: readonly string[],
): Promise<GroupActivityParticipant[]> {
  if (groupIds.length === 0 || participantIds.length === 0) {
    return [];
  }

  const rows = await executor
    .selectFrom("participants")
    .select(["group_id", "id", "name", "anonymized"])
    .where("group_id", "in", groupIds)
    .where("id", "in", participantIds)
    .execute();

  return rows.map((row) => ({
    groupId: row.group_id,
    id: row.id,
    name: row.name,
    anonymized: row.anonymized,
  }));
}
