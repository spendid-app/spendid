import type { Kysely, Transaction } from "kysely";
import type { Database } from "../db/schema";
import { writeTransaction } from "../db/transaction";
import type { GroupLogListener } from "../models/group-log";
import type { GroupMembership, MemberLink } from "../models/memberships";
import { countMembers, findMemberLink } from "../repositories/membership-reads";
import { deleteMembership, setMemberRole } from "../repositories/membership-writes";
import { ApiError } from "../utils/errors";
import { createLogger } from "../utils/logger";
import { announceLogAdvance, appendLogEntries, logEntry } from "./log-entries";
import type { LogContext } from "./log-entries";
import { lockAsOwner, lockMembership } from "./membership-access";

const log = createLogger("groups");

function notMemberError(): ApiError {
  return new ApiError("not_found", "The account is not a member of the group.");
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
 * @param onGroupLogAdvanced - Told after the commit, the departing account included.
 * @throws {ApiError} `ownership_transfer_required` when the owner leaves while other members remain.
 */
export async function leaveGroup(
  db: Kysely<Database>,
  membership: GroupMembership,
  now: number,
  onGroupLogAdvanced: GroupLogListener,
): Promise<void> {
  const { group, userId } = membership;
  const lastSeq = await writeTransaction(db, async (trx) => {
    const link = await lockMembership(trx, membership);

    if (link.role === "owner" && (await countMembers(trx, group.id)) > 1) {
      throw new ApiError(
        "ownership_transfer_required",
        "The owner must transfer ownership to another member before leaving the group.",
      );
    }

    await deleteMembership(trx, group.id, userId);

    return await appendLogEntries(trx, group.id, [
      logEntry("membership", userId, "delete", logContext(membership, now), { participantId: link.participantId }),
    ]);
  });

  log.debug("An account left a group.", {
    groupId: group.id,
    userId,
  });
  announceLogAdvance(onGroupLogAdvanced, group.id, lastSeq, [userId]);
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
 * @param onGroupLogAdvanced - Told after the commit.
 * @throws {ApiError} `invalid_request` when the owner names itself, `not_found` when the account is not a member.
 */
export async function transferOwnership(
  db: Kysely<Database>,
  membership: GroupMembership,
  newOwnerId: string,
  now: number,
  onGroupLogAdvanced: GroupLogListener,
): Promise<void> {
  const { group, userId } = membership;
  const lastSeq = await writeTransaction(db, async (trx) => {
    const formerOwner = await lockAsOwner(trx, membership);
    const newOwner = await readOtherMember(trx, membership, newOwnerId);
    const context = logContext(membership, now);

    await setMemberRole(trx, group.id, userId, "member");
    await setMemberRole(trx, group.id, newOwnerId, "owner");

    return await appendLogEntries(trx, group.id, [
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

  log.debug("The ownership of a group passed to another member.", {
    groupId: group.id,
    formerOwnerId: userId,
    newOwnerId,
  });
  announceLogAdvance(onGroupLogAdvanced, group.id, lastSeq);
}

/**
 * Removes an account from a group: its membership goes, its participant stays, linked to no account.
 *
 * The removed account gets 404 on the group from then on, as if it had never joined.
 *
 * @param membership - Membership of the owner.
 * @param memberId - Account to remove.
 * @param now - Time of the removal, in milliseconds since the epoch.
 * @param onGroupLogAdvanced - Told after the commit, the removed account included.
 * @throws {ApiError} `invalid_request` when the owner names itself, `not_found` when the account is not a member.
 */
export async function removeMember(
  db: Kysely<Database>,
  membership: GroupMembership,
  memberId: string,
  now: number,
  onGroupLogAdvanced: GroupLogListener,
): Promise<void> {
  const { group } = membership;
  const lastSeq = await writeTransaction(db, async (trx) => {
    await lockAsOwner(trx, membership);

    const removed = await readOtherMember(trx, membership, memberId);

    await deleteMembership(trx, group.id, memberId);

    return await appendLogEntries(trx, group.id, [
      logEntry("membership", memberId, "delete", logContext(membership, now), {
        participantId: removed.participantId,
      }),
    ]);
  });

  log.debug("The owner removed a member from a group.", {
    groupId: group.id,
    ownerId: membership.userId,
    memberId,
  });
  announceLogAdvance(onGroupLogAdvanced, group.id, lastSeq, [memberId]);
}
