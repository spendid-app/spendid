import type { MemberRole } from "@spendid/shared";
import type { Executor } from "../db/schema";
import type { MemberProfile } from "../models/members";
import type { MemberAccount, MemberGroup, MemberLink, Membership } from "../models/memberships";
import { avatarUrlOf } from "../models/users";
import type { IdRange } from "../models/snapshot";
import type { EpochMs } from "../utils/time";

/** Membership of an account in a group, deleted or not. */
export type MembershipRecord = {
  readonly group: MemberGroup;
  /** Whether the group is deleted; its memberships stay, so that its former members can be told. */
  readonly groupDeleted: boolean;
  readonly role: MemberRole;
  /** Participant of the group linked to the account, `null` when it is none of them. */
  readonly participantId: string | null;
};

/**
 * Reads the membership of an account in a group, with the group itself.
 *
 * A removed member, like an account that never joined, has no membership: removing a member deletes its row.
 *
 * @param groupId - Group to read, deleted or not.
 * @returns The membership, or `undefined` when the group does not exist or the account is not a member of it.
 */
export async function findMembership(
  executor: Executor,
  groupId: string,
  userId: string,
): Promise<MembershipRecord | undefined> {
  const row = await executor
    .selectFrom("memberships")
    .innerJoin("groups", "groups.id", "memberships.group_id")
    .select(["groups.title", "groups.currency", "groups.deleted_at", "memberships.role", "memberships.participant_id"])
    .where("memberships.group_id", "=", groupId)
    .where("memberships.user_id", "=", userId)
    .executeTakeFirst();

  if (row === undefined) {
    return undefined;
  }

  return {
    group: { id: groupId, title: row.title, currency: row.currency },
    groupDeleted: row.deleted_at !== null,
    role: row.role,
    participantId: row.participant_id,
  };
}

/** Counts the member accounts of a group. */
export async function countMembers(executor: Executor, groupId: string): Promise<number> {
  const row = await executor
    .selectFrom("memberships")
    .select(({ fn }) => fn.countAll<number>().as("count"))
    .where("group_id", "=", groupId)
    .executeTakeFirstOrThrow();

  return row.count;
}

/** Tells whether an account is a member of a group, deleted or not. */
export async function isMember(executor: Executor, groupId: string, userId: string): Promise<boolean> {
  const row = await executor
    .selectFrom("memberships")
    .select("user_id")
    .where("group_id", "=", groupId)
    .where("user_id", "=", userId)
    .executeTakeFirst();

  return row !== undefined;
}

/**
 * Tells whether two accounts are both members of a group that is not deleted.
 *
 * A removed member has no membership row, so a former member shares nothing with the group it left.
 */
export async function shareLiveGroup(executor: Executor, userId: string, otherUserId: string): Promise<boolean> {
  const row = await executor
    .selectFrom("memberships as own")
    .innerJoin("memberships as other", "other.group_id", "own.group_id")
    .innerJoin("groups", "groups.id", "own.group_id")
    .select("own.group_id")
    .where("own.user_id", "=", userId)
    .where("other.user_id", "=", otherUserId)
    .where("groups.deleted_at", "is", null)
    .limit(1)
    .executeTakeFirst();

  return row !== undefined;
}

/**
 * Reads the role and the participant of a member of a group.
 *
 * @param groupId - Group to look in, deleted or not.
 * @returns The link, or `undefined` when the account is not a member of the group.
 */
export async function findMemberLink(
  executor: Executor,
  groupId: string,
  userId: string,
): Promise<MemberLink | undefined> {
  const row = await executor
    .selectFrom("memberships")
    .select(["role", "participant_id"])
    .where("group_id", "=", groupId)
    .where("user_id", "=", userId)
    .executeTakeFirst();

  if (row === undefined) {
    return undefined;
  }

  return { role: row.role, participantId: row.participant_id };
}

/**
 * Finds the member of a group, other than an account, who joined it first.
 *
 * Members who joined at the same time are told apart by the smaller account identifier.
 *
 * @returns The account and its participant, if any, or `undefined` when the group has no other member.
 */
export async function findOldestOtherMember(
  executor: Executor,
  groupId: string,
  userId: string,
): Promise<MemberAccount | undefined> {
  const row = await executor
    .selectFrom("memberships")
    .select(["user_id", "participant_id"])
    .where("group_id", "=", groupId)
    .where("user_id", "!=", userId)
    .orderBy("joined_at")
    .orderBy("user_id")
    .limit(1)
    .executeTakeFirst();

  if (row === undefined) {
    return undefined;
  }

  return { userId: row.user_id, participantId: row.participant_id };
}

/**
 * Lists the member accounts of a group, deleted or not: a deleted group keeps its memberships.
 *
 * @returns The identifiers of the accounts, in no particular order.
 */
export async function listMemberIds(executor: Executor, groupId: string): Promise<string[]> {
  const rows = await executor.selectFrom("memberships").select("user_id").where("group_id", "=", groupId).execute();

  return rows.map((row) => row.user_id);
}

/** Columns of a membership that the clients read. */
type MembershipRow = {
  readonly user_id: string;
  readonly participant_id: string | null;
  readonly role: MemberRole;
};

function toMembership(row: MembershipRow): Membership {
  return { userId: row.user_id, participantId: row.participant_id, role: row.role };
}

/**
 * Reads member accounts of a group as the clients read them.
 *
 * @returns The memberships of the accounts that are members of the group, in no order; another account is left out.
 */
export async function findMemberships(
  executor: Executor,
  groupId: string,
  userIds: readonly string[],
): Promise<Membership[]> {
  if (userIds.length === 0) {
    return [];
  }

  const rows = await executor
    .selectFrom("memberships")
    .select(["user_id", "participant_id", "role"])
    .where("group_id", "=", groupId)
    .where("user_id", "in", userIds)
    .execute();

  return rows.map(toMembership);
}

/**
 * Reads the member accounts of a group in the order of their identifiers, after one of them.
 *
 * @param range - Account after which they start, and how many to read at most.
 */
export async function listMembershipsAfter(executor: Executor, groupId: string, range: IdRange): Promise<Membership[]> {
  let query = executor
    .selectFrom("memberships")
    .select(["user_id", "participant_id", "role"])
    .where("group_id", "=", groupId);

  if (range.after !== undefined) {
    query = query.where("user_id", ">", range.after);
  }

  const rows = await query.orderBy("user_id").limit(range.limit).execute();

  return rows.map(toMembership);
}

/**
 * Finds the member account linked to a participant of a group.
 *
 * @returns The account, or `undefined` when no member account is linked to the participant.
 */
export async function findLinkedAccount(
  executor: Executor,
  groupId: string,
  participantId: string,
): Promise<string | undefined> {
  const row = await executor
    .selectFrom("memberships")
    .select("user_id")
    .where("group_id", "=", groupId)
    .where("participant_id", "=", participantId)
    .executeTakeFirst();

  return row?.user_id;
}

/**
 * Lists the member accounts of a group with their display names and whether they have a profile photo.
 *
 * @returns The accounts, in the order of their identifiers.
 */
export async function listMemberProfiles(executor: Executor, groupId: string): Promise<MemberProfile[]> {
  const rows = await executor
    .selectFrom("memberships")
    .innerJoin("users", "users.id", "memberships.user_id")
    .select(["memberships.user_id", "memberships.participant_id", "users.display_name", "users.avatar_key"])
    .where("memberships.group_id", "=", groupId)
    .orderBy("memberships.user_id")
    .execute();

  return rows.map((row) => ({
    userId: row.user_id,
    participantId: row.participant_id,
    displayName: row.display_name,
    avatarUrl: avatarUrlOf(row.user_id, row.avatar_key),
  }));
}

/** Membership of an account in a group that is not deleted. */
export type LiveMembership = {
  readonly groupId: string;
  readonly role: MemberRole;
  /** Whether the account archived the group for itself. */
  readonly archived: boolean;
  readonly participantId: string | null;
  readonly joinedAt: EpochMs;
};

/**
 * Lists the memberships of an account in groups that are not deleted.
 *
 * @returns Its memberships, in the order of the identifiers of their groups.
 */
export async function listLiveMemberships(executor: Executor, userId: string): Promise<LiveMembership[]> {
  const rows = await executor
    .selectFrom("memberships")
    .innerJoin("groups", "groups.id", "memberships.group_id")
    .select([
      "memberships.group_id",
      "memberships.role",
      "memberships.archived",
      "memberships.participant_id",
      "memberships.joined_at",
    ])
    .where("memberships.user_id", "=", userId)
    .where("groups.deleted_at", "is", null)
    .orderBy("memberships.group_id")
    .execute();

  return rows.map((row) => ({
    groupId: row.group_id,
    role: row.role,
    archived: row.archived,
    participantId: row.participant_id,
    joinedAt: row.joined_at,
  }));
}

/**
 * Lists the groups an account is a member of, deleted ones included.
 *
 * @returns The identifiers of the groups, in order, the order in which a write that spans them locks them.
 */
export async function listGroupIdsOfMember(executor: Executor, userId: string): Promise<string[]> {
  const rows = await executor
    .selectFrom("memberships")
    .select("group_id")
    .where("user_id", "=", userId)
    .orderBy("group_id")
    .execute();

  return rows.map((row) => row.group_id);
}
