import { sql } from "kysely";
import type { Executor } from "../db/schema";
import type { Participant } from "../models/invitations";
import { nameKey } from "../utils/names";

/** Participant to insert, active and not anonymized. */
export type NewParticipant = {
  readonly id: string;
  readonly groupId: string;
  /** Name, already trimmed; its case-insensitive key is derived from it. */
  readonly name: string;
};

/**
 * Inserts an active participant, with the key that keeps its name unique in the group.
 *
 * @param participant - Participant to insert.
 */
export async function insertParticipant(executor: Executor, participant: NewParticipant): Promise<void> {
  await executor
    .insertInto("participants")
    .values({
      id: participant.id,
      group_id: participant.groupId,
      name: participant.name,
      name_key: nameKey(participant.name),
    })
    .execute();
}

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
    .select(["id", "name", "archived", "rev"])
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
 */
export async function isParticipantNameTaken(executor: Executor, groupId: string, name: string): Promise<boolean> {
  const row = await executor
    .selectFrom("participants")
    .select("id")
    .where("group_id", "=", groupId)
    .where("name_key", "=", nameKey(name))
    .where("archived", "=", false)
    .executeTakeFirst();

  return row !== undefined;
}

/**
 * Tells whether any participant of a group, archived ones included, has a name, case-insensitive.
 *
 * @param groupId - Group to look in.
 * @param name - Name to look for.
 */
export async function isNameUsedByAnyParticipant(executor: Executor, groupId: string, name: string): Promise<boolean> {
  const row = await executor
    .selectFrom("participants")
    .select("id")
    .where("group_id", "=", groupId)
    .where("name_key", "=", nameKey(name))
    .executeTakeFirst();

  return row !== undefined;
}

/**
 * Renames a participant with a neutral name, archives it and flags it anonymized, raising its revision.
 *
 * @param groupId - Group of the participant.
 * @param participantId - Participant to anonymize.
 * @param name - Neutral name, unique in the group.
 * @throws {Error} The group has no such participant.
 */
export async function anonymizeParticipant(
  executor: Executor,
  groupId: string,
  participantId: string,
  name: string,
): Promise<void> {
  const result = await executor
    .updateTable("participants")
    .set({
      name,
      name_key: nameKey(name),
      archived: true,
      anonymized: true,
      rev: sql<number>`rev + 1`,
    })
    .where("group_id", "=", groupId)
    .where("id", "=", participantId)
    .executeTakeFirst();

  if (result.numUpdatedRows === 0n) {
    throw new Error(`The participant ${participantId} of the group ${groupId} does not exist.`);
  }
}
