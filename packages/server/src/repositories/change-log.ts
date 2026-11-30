import { sql } from "kysely";
import type { Selectable, Transaction } from "kysely";
import type { Database } from "../db/schema";

type ChangeLogRow = Selectable<Database["change_log"]>;

/** Content of one log row, chosen by the service that writes it. */
export type LogEntry = {
  readonly entity: ChangeLogRow["entity"];
  readonly entityId: ChangeLogRow["entity_id"];
  readonly op: ChangeLogRow["op"];
  /** Account behind the write, `null` for a job. */
  readonly actorUserId: ChangeLogRow["actor_user_id"];
  /** JSON text for the activity feed. */
  readonly summary: ChangeLogRow["summary"];
  /** Milliseconds since the epoch, from the clock of the service. */
  readonly createdAt: ChangeLogRow["created_at"];
};

/** Identity of a log row once written. */
export type WrittenLogEntry = {
  /** Number of the row, contiguous within its group. */
  readonly seq: number;
  /** Random identifier of the row, which tells a restored log apart from the one a client saw. */
  readonly entryId: string;
};

function unknownGroupError(groupId: string): Error {
  return new Error(`The group ${groupId} does not exist.`);
}

/**
 * Takes the write lock of a group without consuming a log number, before any read of the write.
 *
 * On PostgreSQL the group row stays locked until the transaction ends; on SQLite the transaction already holds the
 * only write lock since `BEGIN IMMEDIATE`, and the same statement runs there too.
 *
 * @param trx - Write transaction, or savepoint, of the caller, which commits or rolls it back.
 * @param groupId - Group to lock.
 * @throws An error when the group does not exist, so that nothing runs without the lock.
 */
export async function lockGroup(trx: Transaction<Database>, groupId: string): Promise<void> {
  const result = await trx
    .updateTable("groups")
    .set({ change_seq: sql<number>`change_seq` })
    .where("id", "=", groupId)
    .executeTakeFirst();

  if (result.numUpdatedRows === 0n) {
    throw unknownGroupError(groupId);
  }
}

async function takeNextSeq(trx: Transaction<Database>, groupId: string): Promise<number> {
  const { change_seq: seq } = await trx
    .updateTable("groups")
    .set({ change_seq: sql<number>`change_seq + 1` })
    .where("id", "=", groupId)
    .returning("change_seq")
    .executeTakeFirstOrThrow(() => unknownGroupError(groupId));

  return seq;
}

/**
 * Writes one row of a group's log under the next number of the group's counter.
 *
 * The number is the one the counter returns as it moves on, never one read earlier, so a write that rolls back takes
 * it back with it. Whether to write a row, and with which content, is up to the caller.
 *
 * @param trx - Write transaction, or savepoint, of the caller, which already holds the group lock.
 * @param groupId - Group whose log gets the row.
 * @param entry - Content of the row.
 * @returns The number and the identifier of the row.
 * @throws An error when the group does not exist.
 */
export async function appendLogEntry(
  trx: Transaction<Database>,
  groupId: string,
  entry: LogEntry,
): Promise<WrittenLogEntry> {
  const seq = await takeNextSeq(trx, groupId);
  const entryId = crypto.randomUUID();

  await trx
    .insertInto("change_log")
    .values({
      group_id: groupId,
      seq,
      entry_id: entryId,
      entity: entry.entity,
      entity_id: entry.entityId,
      op: entry.op,
      actor_user_id: entry.actorUserId,
      summary: entry.summary,
      created_at: entry.createdAt,
    })
    .execute();

  return {
    seq,
    entryId,
  };
}
