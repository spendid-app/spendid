import { sql } from "kysely";
import type { Selectable, Transaction } from "kysely";
import type { Database } from "../db/schema";
import { chunksOf, mapInSequence } from "../utils/sequence";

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
 * @returns The number of the last row of the group log when the lock was taken, `0` for an empty log.
 * @throws An error when the group does not exist, so that nothing runs without the lock.
 */
export async function lockGroup(trx: Transaction<Database>, groupId: string): Promise<number> {
  const seq = await lockAndReadSeq(trx, groupId);

  if (seq === undefined) {
    throw unknownGroupError(groupId);
  }

  return seq;
}

/**
 * Takes the write lock of a group as {@link lockGroup} does, unless the group no longer exists.
 *
 * @param trx - Write transaction of the caller.
 * @param groupId - Group to lock.
 * @returns Whether the group exists, and is now locked.
 */
export async function lockGroupIfPresent(trx: Transaction<Database>, groupId: string): Promise<boolean> {
  return (await lockAndReadSeq(trx, groupId)) !== undefined;
}

/** Locks the row of a group and returns its counter, `undefined` when the group does not exist. */
async function lockAndReadSeq(trx: Transaction<Database>, groupId: string): Promise<number | undefined> {
  const row = await trx
    .updateTable("groups")
    .set({ change_seq: sql<number>`change_seq` })
    .where("id", "=", groupId)
    .returning("change_seq")
    .executeTakeFirst();

  return row?.change_seq;
}

/**
 * Reads the number of the last row of a group log, as the transaction of the caller sees it.
 *
 * @param trx - Write transaction of the caller, which already holds the group lock.
 * @param groupId - Group whose log is read.
 * @returns The number of the last row, `0` for an empty log.
 * @throws An error when the group does not exist.
 */
export async function readChangeSeq(trx: Transaction<Database>, groupId: string): Promise<number> {
  const { change_seq: seq } = await trx
    .selectFrom("groups")
    .select("change_seq")
    .where("id", "=", groupId)
    .executeTakeFirstOrThrow(() => unknownGroupError(groupId));

  return seq;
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

/** Rows of a group log that one insert writes at most, well below the parameters either engine may bind. */
const LOG_ROWS_PER_INSERT = 1000;

/**
 * Writes many rows of a group's log under consecutive numbers, taking them from the counter in one step.
 *
 * The counter moves on by the number of rows at once, and the rows get the numbers that end at the value it returns,
 * in their order; a write that rolls back takes them all back. For a write that adds a whole group at once, such as
 * an import, where one counter update per row would cost a query each.
 *
 * @param trx - Write transaction of the caller, which already holds the group lock.
 * @param groupId - Group whose log gets the rows.
 * @param entries - Rows to write, in order.
 * @returns The number of the last row written, `undefined` when there was none.
 * @throws An error when the group does not exist.
 */
export async function appendLogEntryBlock(
  trx: Transaction<Database>,
  groupId: string,
  entries: readonly LogEntry[],
): Promise<number | undefined> {
  if (entries.length === 0) {
    return undefined;
  }

  const { change_seq: lastSeq } = await trx
    .updateTable("groups")
    .set({ change_seq: sql<number>`change_seq + ${entries.length}` })
    .where("id", "=", groupId)
    .returning("change_seq")
    .executeTakeFirstOrThrow(() => unknownGroupError(groupId));
  const firstSeq = lastSeq - entries.length + 1;
  const rows = entries.map((entry, index) => ({
    group_id: groupId,
    seq: firstSeq + index,
    entry_id: crypto.randomUUID(),
    entity: entry.entity,
    entity_id: entry.entityId,
    op: entry.op,
    actor_user_id: entry.actorUserId,
    summary: entry.summary,
    created_at: entry.createdAt,
  }));

  await mapInSequence(chunksOf(rows, LOG_ROWS_PER_INSERT), async (chunk) => {
    await trx.insertInto("change_log").values(chunk).execute();
  });

  return lastSeq;
}
