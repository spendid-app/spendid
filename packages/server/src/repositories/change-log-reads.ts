import type { ChangeEntity, ChangeOp } from "@spendid/shared";
import type { Selectable, SelectQueryBuilder } from "kysely";
import type { Database, Executor } from "../db/schema";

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

/** Rows of a group log to read backwards: those before a number, or the newest without one, at most a count. */
export type LogRangeBefore = {
  readonly beforeSeq: number | undefined;
  readonly limit: number;
};

/** Row of the log of one group among several. */
export type GroupLoggedChange = LoggedChange & {
  readonly groupId: string;
};

/** `membership` row of a group log: an account joined, changed role, left or was removed. */
export type MembershipLogRow = {
  readonly groupId: string;
  readonly seq: number;
  readonly userId: string;
  /** `upsert` while the account is a member from that row on, `delete` once it left or was removed. */
  readonly op: ChangeOp;
  /** JSON text, which names the participant of the account. */
  readonly summary: string;
};

type LogRow = Pick<
  Selectable<Database["change_log"]>,
  "seq" | "entry_id" | "entity" | "entity_id" | "op" | "actor_user_id" | "summary" | "created_at"
>;

function selectLog(executor: Executor, groupId: string): SelectQueryBuilder<Database, "change_log", LogRow> {
  return executor
    .selectFrom("change_log")
    .select(["seq", "entry_id", "entity", "entity_id", "op", "actor_user_id", "summary", "created_at"])
    .where("group_id", "=", groupId);
}

/** Maps a row of the log to the shape the services read. */
export function toLoggedChange(row: LogRow): LoggedChange {
  return {
    seq: row.seq,
    entryId: row.entry_id,
    entity: row.entity,
    entityId: row.entity_id,
    op: row.op,
    actorUserId: row.actor_user_id,
    summary: row.summary,
    createdAt: row.created_at,
  };
}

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
  const rows = await selectLog(executor, groupId)
    .where("seq", ">", range.afterSeq)
    .orderBy("seq")
    .limit(range.limit)
    .execute();

  return rows.map(toLoggedChange);
}

/**
 * Reads rows of a group log backwards, through the primary key of the log.
 *
 * @param groupId - Group of the log.
 * @param range - Number before which the rows stop, none for the newest, and how many to read at most.
 * @returns The rows, newest first.
 */
export async function readLogBefore(
  executor: Executor,
  groupId: string,
  range: LogRangeBefore,
): Promise<LoggedChange[]> {
  let query = selectLog(executor, groupId);

  if (range.beforeSeq !== undefined) {
    query = query.where("seq", "<", range.beforeSeq);
  }

  return (await query.orderBy("seq", "desc").limit(range.limit).execute()).map(toLoggedChange);
}

/**
 * Reads the `membership` rows of some accounts in a group log, through the index of the entities of the log.
 *
 * @param groupId - Group of the log.
 * @param userIds - Accounts whose rows are read.
 * @returns The rows, in the order of their numbers.
 */
export async function readMembershipRows(
  executor: Executor,
  groupId: string,
  userIds: readonly string[],
): Promise<MembershipLogRow[]> {
  return await readMembershipRowsOfGroups(executor, [groupId], userIds);
}

/**
 * Reads the `membership` rows of some accounts in the logs of some groups, through the index of the entities of the log.
 *
 * Every row of these accounts in these groups is read, each with its group. The rows are sorted here rather than by
 * the query, which SQLite would otherwise read through the primary key, over the whole log of each group.
 *
 * @param groupIds - Groups of the logs.
 * @param userIds - Accounts whose rows are read.
 * @returns The rows, in the order of their numbers within each group.
 */
export async function readMembershipRowsOfGroups(
  executor: Executor,
  groupIds: readonly string[],
  userIds: readonly string[],
): Promise<MembershipLogRow[]> {
  if (groupIds.length === 0 || userIds.length === 0) {
    return [];
  }

  const rows = await executor
    .selectFrom("change_log")
    .select(["group_id", "seq", "entity_id", "op", "summary"])
    .where("group_id", "in", groupIds)
    .where("entity", "=", "membership")
    .where("entity_id", "in", userIds)
    .execute();

  return rows
    .map((row) => ({
      groupId: row.group_id,
      seq: row.seq,
      userId: row.entity_id,
      op: row.op,
      summary: row.summary,
    }))
    .toSorted((first, second) => first.seq - second.seq);
}

/**
 * Reads the newest row of each group log among the rows of some entity kinds.
 *
 * Each group reads its log backwards through the primary key `(group_id, seq)` and stops at the first row of one of
 * these kinds, so that the cost does not grow with the length of the logs.
 *
 * @param groupIds - Groups whose logs are read.
 * @param entities - Kinds of entity whose rows count.
 * @returns The newest row of each group whose log holds one of these kinds, in no order.
 */
export async function readNewestLogRows(
  executor: Executor,
  groupIds: readonly string[],
  entities: readonly ChangeEntity[],
): Promise<GroupLoggedChange[]> {
  if (groupIds.length === 0 || entities.length === 0) {
    return [];
  }

  const rows = await executor
    .selectFrom("groups")
    .innerJoin("change_log", (join) =>
      join
        .onRef("change_log.group_id", "=", "groups.id")
        .on((eb) =>
          eb(
            "change_log.seq",
            "=",
            eb
              .selectFrom("change_log as newest")
              .select("newest.seq")
              .whereRef("newest.group_id", "=", "groups.id")
              .where("newest.entity", "in", entities)
              .orderBy("newest.seq", "desc")
              .limit(1),
          ),
        ),
    )
    .select([
      "change_log.group_id",
      "change_log.seq",
      "change_log.entry_id",
      "change_log.entity",
      "change_log.entity_id",
      "change_log.op",
      "change_log.actor_user_id",
      "change_log.summary",
      "change_log.created_at",
    ])
    .where("groups.id", "in", groupIds)
    .execute();

  return rows.map((row) => Object.assign(toLoggedChange(row), { groupId: row.group_id }));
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
