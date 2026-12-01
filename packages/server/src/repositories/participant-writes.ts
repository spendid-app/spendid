import { sql } from "kysely";
import type { Executor } from "../db/schema";
import { nameKey } from "../utils/names";

/** Participant to insert, never anonymized. */
export type NewParticipant = {
  readonly id: string;
  readonly groupId: string;
  /** Name, already trimmed; its case-insensitive key is derived from it. */
  readonly name: string;
  /** Whether it is created archived; active when left out. */
  readonly archived?: boolean;
};

/** Name and archive state that a change of a participant writes. */
export type ParticipantChange = {
  /** Name, already trimmed; its case-insensitive key is derived from it. */
  readonly name: string;
  readonly archived: boolean;
};

/**
 * Inserts a participant, with the key that keeps its name unique among the active participants of the group.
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
      archived: participant.archived ?? false,
    })
    .execute();
}

/**
 * Renames, archives or reactivates a participant, raising its revision.
 *
 * @param groupId - Group of the participant.
 * @param participantId - Participant to change.
 * @param change - Name and archive state to write.
 * @throws {Error} The group has no such participant.
 */
export async function updateParticipant(
  executor: Executor,
  groupId: string,
  participantId: string,
  change: ParticipantChange,
): Promise<void> {
  const result = await executor
    .updateTable("participants")
    .set({
      name: change.name,
      name_key: nameKey(change.name),
      archived: change.archived,
      rev: sql<number>`rev + 1`,
    })
    .where("group_id", "=", groupId)
    .where("id", "=", participantId)
    .executeTakeFirst();

  if (result.numUpdatedRows === 0n) {
    throw new Error(`The participant ${participantId} of the group ${groupId} does not exist.`);
  }
}

/**
 * Deletes a participant for good; the caller checks first that no expense and no member uses it.
 *
 * @param groupId - Group of the participant.
 * @param participantId - Participant to delete.
 */
export async function deleteParticipant(executor: Executor, groupId: string, participantId: string): Promise<void> {
  await executor.deleteFrom("participants").where("group_id", "=", groupId).where("id", "=", participantId).execute();
}
