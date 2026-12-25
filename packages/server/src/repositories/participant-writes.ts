import { sql } from "kysely";
import type { Executor } from "../db/schema";
import { nameKey } from "../utils/names";
import { insertInChunks } from "./chunked-insert";

/** Participant to insert into a group. */
export type NewParticipant = {
  readonly id: string;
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
 * Inserts participants into a group, with the keys that keep the names of its active participants unique.
 *
 * @param participants - Participants to insert, in as many statements as they need; none writes nothing.
 */
export async function insertParticipants(
  executor: Executor,
  groupId: string,
  participants: readonly NewParticipant[],
): Promise<void> {
  await insertInChunks(
    executor,
    "participants",
    participants.map((participant) => ({
      id: participant.id,
      group_id: groupId,
      name: participant.name,
      name_key: nameKey(participant.name),
      archived: participant.archived ?? false,
    })),
  );
}

/**
 * Renames, archives or reactivates a participant, raising its revision.
 *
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
    .set({ name: change.name, name_key: nameKey(change.name), archived: change.archived, rev: sql<number>`rev + 1` })
    .where("group_id", "=", groupId)
    .where("id", "=", participantId)
    .executeTakeFirst();

  if (result.numUpdatedRows === 0n) {
    throw new Error(`The participant ${participantId} of the group ${groupId} does not exist.`);
  }
}

/** Deletes a participant for good; the caller checks first that no expense and no member uses it. */
export async function deleteParticipant(executor: Executor, groupId: string, participantId: string): Promise<void> {
  await executor.deleteFrom("participants").where("group_id", "=", groupId).where("id", "=", participantId).execute();
}
