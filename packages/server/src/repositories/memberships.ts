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
