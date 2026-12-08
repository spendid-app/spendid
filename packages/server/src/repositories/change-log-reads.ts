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

/** `membership` row of a group log: an account joined, changed role, left or was removed. */
export type MembershipLogRow = {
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

function toLoggedChange(row: LogRow): LoggedChange {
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

type MembershipRow = Pick<Selectable<Database["change_log"]>, "seq" | "entity_id" | "op" | "summary">;

function selectMembershipRows(
  executor: Executor,
  groupId: string,
): SelectQueryBuilder<Database, "change_log", MembershipRow> {
  return executor
    .selectFrom("change_log")
    .select(["seq", "entity_id", "op", "summary"])
    .where("group_id", "=", groupId)
    .where("entity", "=", "membership");
}

/**
 * Orders `membership` rows by their numbers.
 *
 * The rows are sorted here rather than by the query, which SQLite would otherwise read through the primary key, over
 * the whole log of the group.
 */
function toMembershipLogRows(rows: readonly MembershipRow[]): MembershipLogRow[] {
  return rows
    .map((row) => ({
      seq: row.seq,
      userId: row.entity_id,
      op: row.op,
      summary: row.summary,
    }))
    .toSorted((first, second) => first.seq - second.seq);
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
  if (userIds.length === 0) {
    return [];
  }

  return toMembershipLogRows(await selectMembershipRows(executor, groupId).where("entity_id", "in", userIds).execute());
}

/**
 * Reads every `membership` row of a group log, through the index of the entities of the log.
 *
 * @param groupId - Group of the log.
 * @returns The rows, in the order of their numbers.
 */
export async function readGroupMembershipRows(executor: Executor, groupId: string): Promise<MembershipLogRow[]> {
  return toMembershipLogRows(await selectMembershipRows(executor, groupId).execute());
}

/**
 * Lists the groups whose log has a `membership` row of an account: those it joined, whether it is still a member.
 *
 * It looks the account up group by group, through the index of the entities of the log, which starts with the group:
 * the cost grows with the number of groups, not with the length of their logs.
 *
 * @param userId - Account to look for.
 * @returns The identifiers of the groups, deleted ones included, in no order.
 */
export async function listGroupIdsEverJoined(executor: Executor, userId: string): Promise<string[]> {
  const rows = await executor
    .selectFrom("groups")
    .select("id")
    .where((eb) =>
      eb.exists(
        eb
          .selectFrom("change_log")
          .select("seq")
          .whereRef("change_log.group_id", "=", "groups.id")
          .where("change_log.entity", "=", "membership")
          .where("change_log.entity_id", "=", userId),
      ),
    )
    .execute();

  return rows.map((row) => row.id);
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
