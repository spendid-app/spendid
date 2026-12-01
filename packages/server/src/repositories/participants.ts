import type { Executor } from "../db/schema";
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
