import type { ChangeEntity } from "@spendid/shared";
import { sql } from "kysely";
import type { RawBuilder, SqlBool } from "kysely";
import type { Executor } from "../db/schema";
import type { LogPlace } from "../models/recent-activity";
import { toLoggedChange } from "./change-log-reads";
import type { GroupLoggedChange } from "./change-log-reads";

/** Rows of the logs of the groups of an account to read: those before a place, of some kinds, at most a count. */
export type RecentLogRange = {
  /** Place of the last row of the previous page; the newest rows without it. */
  readonly before: LogPlace | undefined;
  readonly entities: readonly ChangeEntity[];
  readonly limit: number;
};

/** Group of an account whose log the recent activity reads, and the time its part of a page starts at. */
export type RecentWindow = {
  readonly groupId: string;
  readonly title: string;
  /**
   * Time of the row of the group that comes `limit` rows after the place, in milliseconds.
   *
   * 0 when the group has fewer rows. No row of the group older than it can be on the page.
   */
  readonly since: number;
};

/**
 * Keeps the rows of a log at the time and number of a place or before, whatever their group.
 *
 * The time is compared alone first, so that both databases read the index `change_log_time` as a range.
 */
function atOrBefore(before: LogPlace | undefined): RawBuilder<SqlBool> {
  if (before === undefined) {
    return sql<SqlBool>`1 = 1`;
  }

  const createdAt = sql.ref("change_log.created_at");

  return sql<SqlBool>`${createdAt} <= ${before.createdAt} and (${createdAt} < ${before.createdAt} or ${sql.ref("change_log.seq")} <= ${before.seq})`;
}

/**
 * Reads the groups of an account and where a page of their activity starts in each.
 *
 * Deleted groups and the groups the account archived are left out. Each group reads its log backwards through the index `change_log_time`, from the time and number of `before`
 * included, and stops at the row that comes `limit` rows later, so that the cost grows with the number of groups and
 * the size of the page, never with the length of the logs.
 *
 * @param userId - Member whose groups are read.
 * @param range - Place the page stops before, kinds of entity that count, and how many rows it holds at most.
 * @returns The groups, in no order.
 */
export async function readRecentWindows(
  executor: Executor,
  userId: string,
  range: RecentLogRange,
): Promise<RecentWindow[]> {
  const rows = await executor
    .selectFrom("memberships")
    .innerJoin("groups", "groups.id", "memberships.group_id")
    .select((eb) => [
      "groups.id",
      "groups.title",
      eb.fn
        .coalesce(
          eb
            .selectFrom("change_log")
            .select("change_log.created_at")
            .whereRef("change_log.group_id", "=", "groups.id")
            .where("change_log.entity", "in", range.entities)
            .where(atOrBefore(range.before))
            .orderBy("change_log.created_at", "desc")
            .orderBy("change_log.seq", "desc")
            .limit(1)
            .offset(range.limit),
          eb.lit(0),
        )
        .as("since"),
    ])
    .where("memberships.user_id", "=", userId)
    .where("memberships.archived", "=", false)
    .where("groups.deleted_at", "is", null)
    .execute();

  return rows.map((row) => ({
    groupId: row.id,
    title: row.title,
    since: row.since,
  }));
}

/**
 * Reads the newest rows of the logs of some groups, newest first, by time, then number, then group.
 *
 * Only the rows from `since` on are read, through the index `change_log_time`. Every comparison and order is SQL, the
 * group identifiers included, so that one database always orders them the same way.
 *
 * @param groupIds - Groups whose logs are read.
 * @param since - Time the rows start at, in milliseconds: the latest `since` of the windows of these groups.
 * @param range - Place the rows stop before, kinds of entity that count, and how many rows to read at most.
 * @returns The rows, newest first.
 */
export async function readRecentLogRows(
  executor: Executor,
  groupIds: readonly string[],
  since: number,
  range: RecentLogRange,
): Promise<GroupLoggedChange[]> {
  if (groupIds.length === 0 || range.entities.length === 0) {
    return [];
  }

  const { before } = range;
  const rows = await executor
    .selectFrom("change_log")
    .select(["group_id", "seq", "entry_id", "entity", "entity_id", "op", "actor_user_id", "summary", "created_at"])
    .where("group_id", "in", groupIds)
    .where("created_at", ">=", since)
    .where(atOrBefore(before))
    .where("entity", "in", range.entities)
    .where((eb) =>
      before === undefined
        ? eb.and([])
        : eb(eb.refTuple("created_at", "seq", "group_id"), "<", eb.tuple(before.createdAt, before.seq, before.groupId)),
    )
    .orderBy("created_at", "desc")
    .orderBy("seq", "desc")
    .orderBy("group_id", "desc")
    .limit(range.limit)
    .execute();

  return rows.map((row) => Object.assign(toLoggedChange(row), { groupId: row.group_id }));
}
