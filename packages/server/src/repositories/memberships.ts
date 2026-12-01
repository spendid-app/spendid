import type { MemberRole } from "@spendid/shared";
import type { Executor } from "../db/schema";

/** Group a membership belongs to, as the services of its routes read it. */
export type MemberGroup = {
  readonly id: string;
  readonly title: string;
  /** ISO 4217 code of the only currency of the group. */
  readonly currency: string;
};

/** Membership of an account in a group, deleted or not. */
export type MembershipRecord = {
  readonly group: MemberGroup;
  /** Whether the group is deleted; its memberships stay, so that its former members can be told. */
  readonly groupDeleted: boolean;
  readonly role: MemberRole;
  /** Participant of the group linked to the account. */
  readonly participantId: string;
};

/**
 * Reads the membership of an account in a group, with the group itself.
 *
 * A removed member, like an account that never joined, has no membership: removing a member deletes its row.
 *
 * @param groupId - Group to read, deleted or not.
 * @param userId - Account whose membership is read.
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
    group: {
      id: groupId,
      title: row.title,
      currency: row.currency,
    },
    groupDeleted: row.deleted_at !== null,
    role: row.role,
    participantId: row.participant_id,
  };
}

/** Membership to insert: an account linked to a participant of a group. */
export type NewMembership = {
  readonly groupId: string;
  readonly userId: string;
  readonly participantId: string;
  readonly role: MemberRole;
  /** Milliseconds since the epoch. */
  readonly joinedAt: number;
};

/**
 * Inserts a membership, not archived.
 *
 * @param membership - Membership to insert.
 */
export async function insertMembership(executor: Executor, membership: NewMembership): Promise<void> {
  await executor
    .insertInto("memberships")
    .values({
      group_id: membership.groupId,
      user_id: membership.userId,
      participant_id: membership.participantId,
      role: membership.role,
      joined_at: membership.joinedAt,
    })
    .execute();
}

/**
 * Counts the member accounts of a group.
 *
 * @param groupId - Group whose members are counted.
 */
export async function countMembers(executor: Executor, groupId: string): Promise<number> {
  const row = await executor
    .selectFrom("memberships")
    .select(({ fn }) => fn.countAll<number>().as("count"))
    .where("group_id", "=", groupId)
    .executeTakeFirstOrThrow();

  return row.count;
}

/**
 * Tells whether an account is a member of a group, deleted or not.
 *
 * @param groupId - Group to look in.
 * @param userId - Account to look for.
 */
export async function isMember(executor: Executor, groupId: string, userId: string): Promise<boolean> {
  const row = await executor
    .selectFrom("memberships")
    .select("user_id")
    .where("group_id", "=", groupId)
    .where("user_id", "=", userId)
    .executeTakeFirst();

  return row !== undefined;
}

/** Role and participant of a member of a group. */
export type MemberLink = {
  readonly role: MemberRole;
  readonly participantId: string;
};

/**
 * Reads the role and the participant of a member of a group.
 *
 * @param groupId - Group to look in, deleted or not.
 * @param userId - Member to read.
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

  return {
    role: row.role,
    participantId: row.participant_id,
  };
}

/**
 * Changes the role of a member of a group.
 *
 * @param groupId - Group of the member.
 * @param userId - Member whose role changes.
 * @param role - New role.
 */
export async function setMemberRole(
  executor: Executor,
  groupId: string,
  userId: string,
  role: MemberRole,
): Promise<void> {
  await executor
    .updateTable("memberships")
    .set({ role })
    .where("group_id", "=", groupId)
    .where("user_id", "=", userId)
    .execute();
}

/**
 * Removes the membership of an account: its participant stays in the group, linked to no account.
 *
 * @param groupId - Group the account leaves.
 * @param userId - Account that leaves.
 */
export async function deleteMembership(executor: Executor, groupId: string, userId: string): Promise<void> {
  await executor.deleteFrom("memberships").where("group_id", "=", groupId).where("user_id", "=", userId).execute();
}

/**
 * Archives or unarchives a group for one of its members only.
 *
 * @param groupId - Group to archive.
 * @param userId - Member whose archive changes.
 * @param archived - Whether the group is archived for the member.
 */
export async function setMembershipArchived(
  executor: Executor,
  groupId: string,
  userId: string,
  archived: boolean,
): Promise<void> {
  await executor
    .updateTable("memberships")
    .set({ archived })
    .where("group_id", "=", groupId)
    .where("user_id", "=", userId)
    .execute();
}

/** Account of a member of a group and the participant linked to it. */
export type MemberAccount = {
  readonly userId: string;
  readonly participantId: string;
};

/**
 * Finds the member of a group, other than an account, who joined it first.
 *
 * Members who joined at the same time are told apart by the smaller account identifier.
 *
 * @param groupId - Group to look in.
 * @param userId - Account left out of the search.
 * @returns The account and its participant, or `undefined` when the group has no other member.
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
    .executeTakeFirst();

  if (row === undefined) {
    return undefined;
  }

  return {
    userId: row.user_id,
    participantId: row.participant_id,
  };
}
