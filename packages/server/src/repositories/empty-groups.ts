import type { Expression, ExpressionBuilder, SqlBool } from "kysely";
import type { Database, Executor } from "../db/schema";

/**
 * Builds the condition of a group left without a member account since a time at the latest.
 *
 * The group is not deleted, has no membership, and the last `membership` row of its log, the departure of its last
 * member, was written at or before that time; a group whose log has no such row counts from its creation.
 *
 * @param emptyBefore - Latest time at which the group lost its last member, in milliseconds since the epoch.
 */
function isEmptySince(emptyBefore: number): (eb: ExpressionBuilder<Database, "groups">) => Expression<SqlBool> {
  return function emptySince(eb): Expression<SqlBool> {
    const lastMembershipChange = eb
      .selectFrom("change_log")
      .select((log) => log.fn.max("change_log.created_at").as("created_at"))
      .whereRef("change_log.group_id", "=", "groups.id")
      .where("change_log.entity", "=", "membership");

    return eb.and([
      eb("groups.deleted_at", "is", null),
      eb.not(
        eb.exists(
          eb.selectFrom("memberships").select("memberships.user_id").whereRef("memberships.group_id", "=", "groups.id"),
        ),
      ),
      eb(eb.fn.coalesce(lastMembershipChange, eb.ref("groups.created_at")), "<=", emptyBefore),
    ]);
  };
}

/**
 * Lists the groups left without a member account since a time at the latest.
 *
 * @param emptyBefore - Latest time at which a listed group lost its last member, in milliseconds since the epoch.
 * @returns Their identifiers, in order.
 */
export async function listGroupsEmptyBefore(executor: Executor, emptyBefore: number): Promise<string[]> {
  const rows = await executor
    .selectFrom("groups")
    .select("id")
    .where(isEmptySince(emptyBefore))
    .orderBy("id")
    .execute();

  return rows.map((row) => row.id);
}

/**
 * Tells whether a group is still without a member account since a time at the latest.
 *
 * @param groupId - Group to check.
 * @param emptyBefore - Latest time at which it lost its last member, in milliseconds since the epoch.
 */
export async function isGroupEmptyBefore(executor: Executor, groupId: string, emptyBefore: number): Promise<boolean> {
  const row = await executor
    .selectFrom("groups")
    .select("id")
    .where("id", "=", groupId)
    .where(isEmptySince(emptyBefore))
    .executeTakeFirst();

  return row !== undefined;
}

/**
 * Deletes a group for good, with everything it holds, its log included, which cascade.
 *
 * @param groupId - Group to delete; the caller checked under its lock that nobody is a member of it.
 */
export async function eraseGroup(executor: Executor, groupId: string): Promise<void> {
  await executor.deleteFrom("groups").where("id", "=", groupId).execute();
}
