import { sql } from "kysely";
import type { Executor } from "../db/schema";

/** Group to insert, with the token of its first invitation link. */
export type NewGroup = {
  readonly id: string;
  readonly title: string;
  readonly description: string | null;
  readonly icon: string | null;
  /** ISO 4217 code of the only currency of the group. */
  readonly currency: string;
  readonly joinToken: string;
  readonly createdBy: string;
  readonly createdAt: number;
};

/** Settings of a group that a `group.update` changes, with the revision of the group. */
export type GroupSettings = {
  readonly title: string;
  readonly description: string | null;
  readonly icon: string | null;
  /** ISO 4217 code of the only currency of the group. */
  readonly currency: string;
  readonly rev: number;
};

/**
 * Finds the group whose current invitation link has a token, unless it is deleted.
 *
 * A regenerated link no longer matches: the group holds only its current token.
 *
 * @param token - Token of the invitation link.
 * @returns The identifier of the group, or `undefined` when no group that is not deleted has this token.
 */
export async function findJoinableGroupId(executor: Executor, token: string): Promise<string | undefined> {
  const row = await executor
    .selectFrom("groups")
    .select("id")
    .where("join_token", "=", token)
    .where("deleted_at", "is", null)
    .executeTakeFirst();

  return row?.id;
}

/**
 * Inserts a group unless a group already has its identifier.
 *
 * @param group - Group to insert.
 * @returns Whether the group was inserted; `false` when its identifier was already taken.
 */
export async function insertGroupIfAbsent(executor: Executor, group: NewGroup): Promise<boolean> {
  const result = await executor
    .insertInto("groups")
    .values({
      id: group.id,
      title: group.title,
      description: group.description,
      icon: group.icon,
      currency: group.currency,
      join_token: group.joinToken,
      created_by: group.createdBy,
      created_at: group.createdAt,
    })
    .onConflict((conflict) => conflict.column("id").doNothing())
    .executeTakeFirst();

  return result.numInsertedOrUpdatedRows === 1n;
}

/**
 * Tells whether an account created a group that is not deleted.
 *
 * @param groupId - Group to check.
 * @param userId - Account that may have created it.
 */
export async function isCreatorOf(executor: Executor, groupId: string, userId: string): Promise<boolean> {
  const row = await executor
    .selectFrom("groups")
    .select("id")
    .where("id", "=", groupId)
    .where("created_by", "=", userId)
    .where("deleted_at", "is", null)
    .executeTakeFirst();

  return row !== undefined;
}

/**
 * Reads the settings of a group, deleted or not.
 *
 * @param groupId - Group to read.
 * @returns The settings, or `undefined` when the group does not exist.
 */
export async function readGroupSettings(executor: Executor, groupId: string): Promise<GroupSettings | undefined> {
  return await executor
    .selectFrom("groups")
    .select(["title", "description", "icon", "currency", "rev"])
    .where("id", "=", groupId)
    .executeTakeFirst();
}

/**
 * Replaces the settings of a group and its revision.
 *
 * @param groupId - Group to change.
 * @param settings - New settings, with the new revision.
 */
export async function writeGroupSettings(executor: Executor, groupId: string, settings: GroupSettings): Promise<void> {
  await executor
    .updateTable("groups")
    .set({
      title: settings.title,
      description: settings.description,
      icon: settings.icon,
      currency: settings.currency,
      rev: settings.rev,
    })
    .where("id", "=", groupId)
    .execute();
}

/**
 * Reads the title of a group.
 *
 * @param groupId - Group to read, deleted or not.
 * @returns The title, or `undefined` when the group does not exist.
 */
export async function readGroupTitle(executor: Executor, groupId: string): Promise<string | undefined> {
  const row = await executor.selectFrom("groups").select("title").where("id", "=", groupId).executeTakeFirst();

  return row?.title;
}

/**
 * Replaces the invitation link of a group, which revokes the previous one, and raises the revision of the group.
 *
 * The link is part of the group as its members read it: the new revision makes their copies take the new link.
 *
 * @param groupId - Group whose link changes.
 * @param token - Token of the new link.
 */
export async function replaceJoinToken(executor: Executor, groupId: string, token: string): Promise<void> {
  await executor
    .updateTable("groups")
    .set({
      join_token: token,
      rev: sql<number>`rev + 1`,
    })
    .where("id", "=", groupId)
    .execute();
}

/**
 * Deletes a group logically: its rows and its memberships stay, so that its former members can be told.
 *
 * @param groupId - Group to delete.
 * @param deletedAt - Time of the deletion, in milliseconds since the epoch.
 */
export async function markGroupDeleted(executor: Executor, groupId: string, deletedAt: number): Promise<void> {
  await executor.updateTable("groups").set({ deleted_at: deletedAt }).where("id", "=", groupId).execute();
}

/**
 * Tells whether a group is deleted.
 *
 * @param groupId - Group to check, which exists.
 */
export async function isGroupDeleted(executor: Executor, groupId: string): Promise<boolean> {
  const row = await executor
    .selectFrom("groups")
    .select("deleted_at")
    .where("id", "=", groupId)
    .executeTakeFirstOrThrow();

  return row.deleted_at !== null;
}

/**
 * Lists the groups deleted before a time.
 *
 * @param deletedBefore - Time before which a deletion counts, in milliseconds since the epoch.
 * @returns The identifiers of the groups.
 */
export async function listGroupsDeletedBefore(executor: Executor, deletedBefore: number): Promise<string[]> {
  const rows = await executor
    .selectFrom("groups")
    .select("id")
    .where("deleted_at", "<", deletedBefore)
    .orderBy("id")
    .execute();

  return rows.map((row) => row.id);
}

/**
 * Deletes for good a group deleted before a time, with everything it holds, its log and memberships included.
 *
 * @param groupId - Group to delete.
 * @param deletedBefore - Time before which its deletion must have happened, in milliseconds since the epoch.
 * @returns Whether the group was deleted; `false` when it is live, deleted since, or already gone.
 */
export async function deleteGroupDeletedBefore(
  executor: Executor,
  groupId: string,
  deletedBefore: number,
): Promise<boolean> {
  const result = await executor
    .deleteFrom("groups")
    .where("id", "=", groupId)
    .where("deleted_at", "<", deletedBefore)
    .executeTakeFirst();

  return result.numDeletedRows > 0n;
}
