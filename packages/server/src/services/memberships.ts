import type { MemberRole } from "@spendid/shared";
import type { Kysely } from "kysely";
import type { Database } from "../db/schema";
import { findMembership } from "../repositories/memberships";
import type { MemberGroup } from "../repositories/memberships";
import { ApiError } from "../utils/errors";

/** What a route of a group knows of its caller: the account, the group, its role and its participant. */
export type GroupMembership = {
  readonly userId: string;
  readonly group: MemberGroup;
  readonly role: MemberRole;
  /** Participant of the group linked to the account. */
  readonly participantId: string;
};

/**
 * Reads the membership of the signed-in account in a group, which every route of the group needs.
 *
 * An unknown group, a group the account never joined and a group it was removed from answer the same 404, so that
 * the existence of a group is never revealed. Only a member of a group when it was deleted learns that it was.
 *
 * @param userId - Signed-in account.
 * @param groupId - Group of the route, as the path gives it.
 * @returns The membership of the account in the group.
 * @throws {ApiError} `not_found` when the account is not a member of the group, `group_deleted` when the group was
 *   deleted.
 */
export async function readMembership(db: Kysely<Database>, userId: string, groupId: string): Promise<GroupMembership> {
  const membership = await findMembership(db, groupId, userId);

  if (membership === undefined) {
    throw new ApiError("not_found", "The group does not exist or is not shared with this account.");
  }

  if (membership.groupDeleted) {
    throw new ApiError("group_deleted", "The group was deleted.");
  }

  return {
    userId,
    group: membership.group,
    role: membership.role,
    participantId: membership.participantId,
  };
}

/**
 * Lets only the owner of the group go on.
 *
 * @param membership - Membership of the caller in the group.
 * @throws {ApiError} `forbidden` when the caller is a member without the `owner` role.
 */
export function assertOwner(membership: GroupMembership): void {
  if (membership.role !== "owner") {
    throw new ApiError("forbidden", "Only the owner of the group can perform this action.");
  }
}
