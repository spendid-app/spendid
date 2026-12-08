import type { Kysely, Transaction } from "kysely";
import type { Database } from "../db/schema";
import type { GroupMembership, MemberLink } from "../models/memberships";
import { lockGroup } from "../repositories/change-log";
import { isGroupDeleted } from "../repositories/groups";
import { findMemberLink, findMembership } from "../repositories/membership-reads";
import { ApiError } from "../utils/errors";

/**
 * Reads the membership of the signed-in account in a group, which every route of the group needs.
 *
 * An unknown group, a group the account never joined and a group it was removed from answer the same 404, so that
 * the existence of a group is never revealed. Only a member of a group when it was deleted learns that it was.
 *
 * @param db - Database, or the read transaction of a route that must see the membership with what it reads.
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

/**
 * Takes the group lock, then reads again the membership of the caller, which the middleware read before the lock.
 *
 * A write that changes the members of a group starts with it, so that two such writes never act on the same state:
 * a member removed or a group deleted in the meantime is answered as the middleware would have answered it.
 *
 * @param trx - Write transaction of the service.
 * @param membership - Membership of the caller, as the middleware read it.
 * @returns The role and the participant of the caller, under the lock.
 * @throws {ApiError} `group_deleted` when the group was deleted in the meantime, `not_found` when the caller is no
 *   longer a member.
 */
export async function lockMembership(trx: Transaction<Database>, membership: GroupMembership): Promise<MemberLink> {
  await lockGroup(trx, membership.group.id);

  return await rereadMembership(trx, membership);
}

/**
 * Reads again, under the group lock that the caller already holds, the membership that the middleware read before it.
 *
 * @param trx - Write transaction of the service, which holds the group lock.
 * @param membership - Membership of the caller, as the middleware read it.
 * @returns The role and the participant of the caller, under the lock.
 * @throws {ApiError} `group_deleted` when the group was deleted in the meantime, `not_found` when the caller is no
 *   longer a member.
 */
export async function rereadMembership(trx: Transaction<Database>, membership: GroupMembership): Promise<MemberLink> {
  const { group, userId } = membership;

  if (await isGroupDeleted(trx, group.id)) {
    throw new ApiError("group_deleted", "The group was deleted.");
  }

  const link = await findMemberLink(trx, group.id, userId);

  if (link === undefined) {
    throw new ApiError("not_found", "The group does not exist or is not shared with this account.");
  }

  return link;
}

/**
 * Takes the group lock and checks, under it, that the caller is still the owner of the group.
 *
 * @param trx - Write transaction of the service.
 * @param membership - Membership of the caller, as the middleware read it.
 * @returns The role and the participant of the owner, under the lock.
 * @throws {ApiError} `forbidden` when the caller is no longer the owner, or an error of {@link lockMembership}.
 */
export async function lockAsOwner(trx: Transaction<Database>, membership: GroupMembership): Promise<MemberLink> {
  await lockGroup(trx, membership.group.id);

  return await rereadOwnership(trx, membership);
}

/**
 * Checks, under the group lock that the caller already holds, that the caller is still the owner of the group.
 *
 * @param trx - Write transaction of the service, which holds the group lock.
 * @param membership - Membership of the caller, as the middleware read it.
 * @returns The role and the participant of the owner, under the lock.
 * @throws {ApiError} `forbidden` when the caller is no longer the owner, or an error of {@link rereadMembership}.
 */
export async function rereadOwnership(trx: Transaction<Database>, membership: GroupMembership): Promise<MemberLink> {
  const link = await rereadMembership(trx, membership);

  assertOwner({
    ...membership,
    role: link.role,
  });

  return link;
}
