import type { Kysely, Transaction } from "kysely";
import type { Database } from "../db/schema";
import type { GroupLogListener } from "../models/group-log";
import type { GroupMembership, MemberLink } from "../models/memberships";
import { countMembers, findMemberLink } from "../repositories/membership-reads";
import { deleteMembership, setMemberRole } from "../repositories/membership-writes";
import { ApiError } from "../utils/errors";
import { createLogger } from "../utils/logger";
import { runGroupWrite } from "./group-writes";
import { appendLogEntries, logEntry } from "./log-entries";

const log = createLogger("groups");

function notMemberError(): ApiError {
  return new ApiError("not_found", "The account is not a member of the group.");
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

  await runGroupWrite(
    {
      db,
      onGroupLogAdvanced,
    },
    {
      kind: "member",
      membership,
      now,
      work: async (scope) => {
        const { role, participantId } = scope.link;

        if (role === "owner" && (await countMembers(scope.trx, group.id)) > 1) {
          throw new ApiError(
            "ownership_transfer_required",
            "The owner must transfer ownership to another member before leaving the group.",
          );
        }

        await deleteMembership(scope.trx, group.id, userId);
        await appendLogEntries(scope.trx, group.id, [
          logEntry("membership", userId, "delete", scope.log, { participantId }),
        ]);
        scope.tellFormerMember(userId);
      },
    },
  );

  log.debug("An account left a group.", {
    groupId: group.id,
    userId,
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

  await runGroupWrite(
    {
      db,
      onGroupLogAdvanced,
    },
    {
      kind: "owner",
      membership,
      now,
      work: async (scope) => {
        const newOwner = await readOtherMember(scope.trx, membership, newOwnerId);

        await setMemberRole(scope.trx, group.id, userId, "member");
        await setMemberRole(scope.trx, group.id, newOwnerId, "owner");
        await appendLogEntries(scope.trx, group.id, [
          logEntry("membership", userId, "upsert", scope.log, {
            participantId: scope.link.participantId,
            role: "member",
          }),
          logEntry("membership", newOwnerId, "upsert", scope.log, {
            participantId: newOwner.participantId,
            role: "owner",
          }),
        ]);
      },
    },
  );

  log.debug("The ownership of a group passed to another member.", {
    groupId: group.id,
    formerOwnerId: userId,
    newOwnerId,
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

  await runGroupWrite(
    {
      db,
      onGroupLogAdvanced,
    },
    {
      kind: "owner",
      membership,
      now,
      work: async (scope) => {
        const removed = await readOtherMember(scope.trx, membership, memberId);

        await deleteMembership(scope.trx, group.id, memberId);
        await appendLogEntries(scope.trx, group.id, [
          logEntry("membership", memberId, "delete", scope.log, { participantId: removed.participantId }),
        ]);
        scope.tellFormerMember(memberId);
      },
    },
  );

  log.debug("The owner removed a member from a group.", {
    groupId: group.id,
    ownerId: membership.userId,
    memberId,
  });
}
