import { sql } from "kysely";
import type { Executor } from "../db/schema";
import { nameKey } from "../utils/names";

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
