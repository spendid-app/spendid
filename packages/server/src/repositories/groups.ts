import type { MemberRole } from "@spendid/shared";
import { sql } from "kysely";
import type { SelectQueryBuilder } from "kysely";
import type { Database, Executor } from "../db/schema";
import type { Group } from "../models/groups";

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

/** Where a page of the groups of an account starts and how long it is. */
export type GroupPageRange = {
  /** Identifier of the last group of the previous page; the first page when undefined. */
  readonly after: string | undefined;
  readonly limit: number;
};

/** Columns of a group and of the membership of one of its members. */
type MemberGroupRow = {
  id: string;
  title: string;
  description: string | null;
  icon: string | null;
  currency: string;
  join_token: string;
  change_seq: number;
  rev: number;
  role: MemberRole;
  archived: boolean;
  participant_id: string;
};

type MemberGroupQuery = SelectQueryBuilder<Database, "memberships" | "groups", MemberGroupRow>;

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

function selectMemberGroups(executor: Executor, userId: string): MemberGroupQuery {
  return executor
    .selectFrom("memberships")
    .innerJoin("groups", "groups.id", "memberships.group_id")
    .select([
      "groups.id",
      "groups.title",
      "groups.description",
      "groups.icon",
      "groups.currency",
      "groups.join_token",
      "groups.change_seq",
      "groups.rev",
      "memberships.role",
      "memberships.archived",
      "memberships.participant_id",
    ])
    .where("memberships.user_id", "=", userId)
    .where("groups.deleted_at", "is", null);
}

function toGroup(row: MemberGroupRow): Group {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    icon: row.icon,
    currencyCode: row.currency,
    role: row.role,
    archived: row.archived,
    participantId: row.participant_id,
    invitationToken: row.join_token,
    changeSeq: row.change_seq,
    rev: row.rev,
  };
}

/**
 * Reads a group that is not deleted as one of its members sees it.
 *
 * @param groupId - Group to read.
 * @param userId - Member whose role, archive and participant are read.
 * @returns The group, or `undefined` when the account is not a member of it or the group is deleted.
 */
export async function findMemberGroup(executor: Executor, groupId: string, userId: string): Promise<Group | undefined> {
  const row = await selectMemberGroups(executor, userId).where("groups.id", "=", groupId).executeTakeFirst();

  return row === undefined ? undefined : toGroup(row);
}

/**
 * Reads one page of the groups that an account is a member of, deleted groups left out, by identifier.
 *
 * @param userId - Member whose groups are read.
 * @param range - Where the page starts and how many groups it holds at most.
 * @returns The groups of the page, in the order of their identifiers.
 */
export async function listMemberGroups(executor: Executor, userId: string, range: GroupPageRange): Promise<Group[]> {
  const query = selectMemberGroups(executor, userId);
  const rows = await (range.after === undefined ? query : query.where("groups.id", ">", range.after))
    .orderBy("groups.id")
    .limit(range.limit)
    .execute();

  return rows.map(toGroup);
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
