import type { MemberRole } from "@spendid/shared";
import type { Executor } from "../db/schema";
import type { EpochMs } from "../utils/time";

/** Membership to insert: an account, linked to a participant of the group or to none. */
export type NewMembership = {
  readonly groupId: string;
  readonly userId: string;
  readonly participantId: string | null;
  readonly role: MemberRole;
  readonly joinedAt: EpochMs;
};

/** Inserts a membership, not archived. */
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

/** Changes the role of a member of a group. */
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
 * Links a member of a group to another of its participants, or to none.
 *
 * @param participantId - Participant that no other account is linked to, `null` to unlink the member.
 */
export async function setMemberParticipant(
  executor: Executor,
  groupId: string,
  userId: string,
  participantId: string | null,
): Promise<void> {
  await executor
    .updateTable("memberships")
    .set({ participant_id: participantId })
    .where("group_id", "=", groupId)
    .where("user_id", "=", userId)
    .execute();
}

/** Removes the membership of an account: its participant stays in the group, linked to no account. */
export async function deleteMembership(executor: Executor, groupId: string, userId: string): Promise<void> {
  await executor.deleteFrom("memberships").where("group_id", "=", groupId).where("user_id", "=", userId).execute();
}

/**
 * Archives or unarchives a group for one of its members only.
 *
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
