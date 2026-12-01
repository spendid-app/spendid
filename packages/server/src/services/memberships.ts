import type { MemberRole } from "@spendid/shared";
import type { Kysely, Transaction } from "kysely";
import type { Database } from "../db/schema";
import { writeTransaction } from "../db/transaction";
import { lockGroup } from "../repositories/change-log";
import { isGroupDeleted } from "../repositories/groups";
import {
  countMembers,
  deleteMembership,
  findMemberLink,
  findMembership,
  setMemberRole,
  setMembershipArchived,
} from "../repositories/memberships";
import type { MemberGroup, MemberLink } from "../repositories/memberships";
import { ApiError } from "../utils/errors";
import { appendLogEntries, logEntry } from "./log-entries";
import type { LogContext } from "./log-entries";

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

function notMemberError(): ApiError {
  return new ApiError("not_found", "The account is not a member of the group.");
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
async function lockMembership(trx: Transaction<Database>, membership: GroupMembership): Promise<MemberLink> {
  const { group, userId } = membership;

  await lockGroup(trx, group.id);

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
  const link = await lockMembership(trx, membership);

  assertOwner({
    ...membership,
    role: link.role,
  });

  return link;
}

function logContext(membership: GroupMembership, now: number): LogContext {
  return {
    actorUserId: membership.userId,
    now,
  };
}

/**
 * Leaves a group: the membership goes, the participant stays, linked to no account.
 *
 * The owner leaves only as the last member; otherwise ownership must first pass to another member. A group left
 * without members stays, and the first account that joins it becomes its owner.
 *
 * @param membership - Membership of the caller.
 * @param now - Time of the departure, in milliseconds since the epoch.
 * @throws {ApiError} `ownership_transfer_required` when the owner leaves while other members remain.
 */
export async function leaveGroup(db: Kysely<Database>, membership: GroupMembership, now: number): Promise<void> {
  const { group, userId } = membership;

  await writeTransaction(db, async (trx) => {
    const link = await lockMembership(trx, membership);

    if (link.role === "owner" && (await countMembers(trx, group.id)) > 1) {
      throw new ApiError(
        "ownership_transfer_required",
        "The owner must transfer ownership to another member before leaving the group.",
      );
    }

    await deleteMembership(trx, group.id, userId);
    await appendLogEntries(trx, group.id, [
      logEntry("membership", userId, "delete", logContext(membership, now), { participantId: link.participantId }),
    ]);
  });
}

async function readOtherMember(
  trx: Transaction<Database>,
  membership: GroupMembership,
  otherId: string,
): Promise<MemberLink> {
  if (otherId === membership.userId) {
    throw new ApiError("invalid_request", "The account must name another member than itself.");
  }

  const link = await findMemberLink(trx, membership.group.id, otherId);

  if (link === undefined) {
    throw notMemberError();
  }

  return link;
}

/**
 * Passes the ownership of a group to another member; the former owner stays as a member.
 *
 * @param membership - Membership of the owner.
 * @param newOwnerId - Member that becomes the owner.
 * @param now - Time of the transfer, in milliseconds since the epoch.
 * @throws {ApiError} `invalid_request` when the owner names itself, `not_found` when the account is not a member.
 */
export async function transferOwnership(
  db: Kysely<Database>,
  membership: GroupMembership,
  newOwnerId: string,
  now: number,
): Promise<void> {
  const { group, userId } = membership;

  await writeTransaction(db, async (trx) => {
    const formerOwner = await lockAsOwner(trx, membership);
    const newOwner = await readOtherMember(trx, membership, newOwnerId);
    const context = logContext(membership, now);

    await setMemberRole(trx, group.id, userId, "member");
    await setMemberRole(trx, group.id, newOwnerId, "owner");
    await appendLogEntries(trx, group.id, [
      logEntry("membership", userId, "upsert", context, {
        participantId: formerOwner.participantId,
        role: "member",
      }),
      logEntry("membership", newOwnerId, "upsert", context, {
        participantId: newOwner.participantId,
        role: "owner",
      }),
    ]);
  });
}

/**
 * Removes an account from a group: its membership goes, its participant stays, linked to no account.
 *
 * The removed account gets 404 on the group from then on, as if it had never joined.
 *
 * @param membership - Membership of the owner.
 * @param memberId - Account to remove.
 * @param now - Time of the removal, in milliseconds since the epoch.
 * @throws {ApiError} `invalid_request` when the owner names itself, `not_found` when the account is not a member.
 */
export async function removeMember(
  db: Kysely<Database>,
  membership: GroupMembership,
  memberId: string,
  now: number,
): Promise<void> {
  const { group } = membership;

  await writeTransaction(db, async (trx) => {
    await lockAsOwner(trx, membership);

    const removed = await readOtherMember(trx, membership, memberId);

    await deleteMembership(trx, group.id, memberId);
    await appendLogEntries(trx, group.id, [
      logEntry("membership", memberId, "delete", logContext(membership, now), {
        participantId: removed.participantId,
      }),
    ]);
  });
}

/**
 * Archives or unarchives a group for the caller only: the other members see no change.
 *
 * The archive is outside the group log: it takes no lock, writes no log row and leaves the number of the group as it
 * is, so no member is told to synchronize.
 *
 * @param membership - Membership of the caller.
 * @param archived - Whether the group is archived for the caller.
 */
export async function archiveGroup(
  db: Kysely<Database>,
  membership: GroupMembership,
  archived: boolean,
): Promise<void> {
  await writeTransaction(db, async (trx) => {
    await setMembershipArchived(trx, membership.group.id, membership.userId, archived);
  });
}
