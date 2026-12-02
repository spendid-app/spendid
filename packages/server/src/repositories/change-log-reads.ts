import type { ChangeEntity, ChangeOp } from "@spendid/shared";
import type { Executor } from "../db/schema";

/** Row of a group log, as the changes of the group read it. */
export type LoggedChange = {
  readonly seq: number;
  readonly entryId: string;
  readonly entity: ChangeEntity;
  /** Entity the row is about; the account for a membership. */
  readonly entityId: string;
  readonly op: ChangeOp;
  /** Account behind the write, `null` for a job. */
  readonly actorUserId: string | null;
  /** JSON text for the activity feed. */
  readonly summary: string;
  /** Milliseconds since the epoch. */
  readonly createdAt: number;
};

/** Where the log of a group stands: its last number, and the oldest number a client may catch up from. */
export type LogPosition = {
  /** Number of the last row of the log, 0 before the first one. */
  readonly lastSeq: number;
  /** A client whose last number is below it must reload the snapshot. */
  readonly minValidSeq: number;
};

/** Rows of a group log to read: those after a number, at most a count of them. */
export type LogRange = {
  readonly afterSeq: number;
  readonly limit: number;
};

/**
 * Reads where the log of a group stands.
 *
 * @param groupId - Group whose log is read, deleted or not.
 * @returns The position, or `undefined` when the group does not exist.
 */
export async function readLogPosition(executor: Executor, groupId: string): Promise<LogPosition | undefined> {
  const row = await executor
    .selectFrom("groups")
    .select(["change_seq", "min_valid_seq"])
    .where("id", "=", groupId)
    .executeTakeFirst();

  return row === undefined
    ? undefined
    : {
        lastSeq: row.change_seq,
        minValidSeq: row.min_valid_seq,
      };
}

/**
 * Reads the random identifier of one row of a group log.
 *
 * @param groupId - Group of the log.
 * @param seq - Number of the row.
 * @returns The identifier, or `undefined` when the log has no row with this number.
 */
export async function findEntryId(executor: Executor, groupId: string, seq: number): Promise<string | undefined> {
  const row = await executor
    .selectFrom("change_log")
    .select("entry_id")
    .where("group_id", "=", groupId)
    .where("seq", "=", seq)
    .executeTakeFirst();

  return row?.entry_id;
}

/**
 * Reads rows of a group log after a number.
 *
 * @param groupId - Group of the log.
 * @param range - Number after which the rows start, and how many to read at most.
 * @returns The rows, in the order of their numbers.
 */
export async function readLogAfter(executor: Executor, groupId: string, range: LogRange): Promise<LoggedChange[]> {
  const rows = await executor
    .selectFrom("change_log")
    .select(["seq", "entry_id", "entity", "entity_id", "op", "actor_user_id", "summary", "created_at"])
    .where("group_id", "=", groupId)
    .where("seq", ">", range.afterSeq)
    .orderBy("seq")
    .limit(range.limit)
    .execute();

  return rows.map((row) => ({
    seq: row.seq,
    entryId: row.entry_id,
    entity: row.entity,
    entityId: row.entity_id,
    op: row.op,
    actorUserId: row.actor_user_id,
    summary: row.summary,
    createdAt: row.created_at,
  }));
}

/**
 * Tells whether the log of a group has a row about an entity kind, even one whose data the purge removed since.
 *
 * It reads the rows of the group through the primary key of the log and stops at the first one of that kind.
 *
 * @param groupId - Group of the log.
 * @param entity - Kind of entity to look for.
 */
export async function hasLogRowAbout(executor: Executor, groupId: string, entity: ChangeEntity): Promise<boolean> {
  const row = await executor
    .selectFrom("change_log")
    .select("seq")
    .where("group_id", "=", groupId)
    .where("entity", "=", entity)
    .limit(1)
    .executeTakeFirst();

  return row !== undefined;
}
