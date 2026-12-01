import type { MemberRole } from "@spendid/shared";
import type { Executor } from "../db/schema";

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
