import type { Kysely, Transaction } from "kysely";
import type { Database, Executor } from "../../db/schema";
import type { GroupLogListener } from "../../models/group-log";
import type { MemberProfile } from "../../models/members";
import type { GroupMembership, MemberLink } from "../../models/memberships";
import { countMembers, findMemberLink, listMemberProfiles } from "../../repositories/membership-reads";
import { deleteMembership, setMemberParticipant, setMemberRole } from "../../repositories/membership-writes";
import { ApiError } from "../../utils/errors";
import { createLogger } from "../../utils/logger";
import { runGroupWrite } from "./group-writes";
import { replaceInvitation } from "./invitation-regeneration";
import { appendLogEntries } from "./log-entries";
import { membershipLogEntry } from "./membership-log";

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
    { db, onGroupLogAdvanced },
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
          membershipLogEntry(userId, { op: "delete", participantId }, scope.log),
        ]);
        scope.tellFormerMember(userId);
      },
    },
  );

  log.debug("An account left a group.", { groupId: group.id, userId });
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
 * @param now - Time of the transfer, in milliseconds since the epoch.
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
    { db, onGroupLogAdvanced },
    {
      kind: "owner",
      membership,
      now,
      work: async (scope) => {
        const newOwner = await readOtherMember(scope.trx, membership, newOwnerId);

        await setMemberRole(scope.trx, group.id, userId, "member");
        await setMemberRole(scope.trx, group.id, newOwnerId, "owner");
        await appendLogEntries(scope.trx, group.id, [
          membershipLogEntry(
            userId,
            { op: "upsert", participantId: scope.link.participantId, role: "member", roleChanged: true },
            scope.log,
          ),
          membershipLogEntry(
            newOwnerId,
            { op: "upsert", participantId: newOwner.participantId, role: "owner", roleChanged: true },
            scope.log,
          ),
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
 * The removed account gets 404 on the group from then on, as if it had never joined. It read the invitation link as a
 * member, so the link is replaced in the same transaction: the former one would let it join again.
 *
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
    { db, onGroupLogAdvanced },
    {
      kind: "owner",
      membership,
      now,
      work: async (scope) => {
        const removed = await readOtherMember(scope.trx, membership, memberId);

        await deleteMembership(scope.trx, group.id, memberId);
        // Logged first: the list of groups describes a group by its newest row, which must tell the removal.
        await replaceInvitation(scope);
        await appendLogEntries(scope.trx, group.id, [
          membershipLogEntry(memberId, { op: "delete", participantId: removed.participantId }, scope.log),
        ]);
        scope.tellFormerMember(memberId);
      },
    },
  );

  log.debug("The owner removed a member from a group.", { groupId: group.id, ownerId: membership.userId, memberId });
}

/**
 * Unlinks another member from its participant, which stays in the group, linked to no account.
 *
 * The account stays a member, none of the participants. A member who is none of them already is left as it is.
 *
 * @param now - Time of the change, in milliseconds since the epoch.
 * @param onGroupLogAdvanced - Told after the commit when the link changed.
 * @throws {ApiError} `invalid_request` when the owner names itself, `not_found` when the account is not a member.
 */
export async function unlinkMember(
  db: Kysely<Database>,
  membership: GroupMembership,
  memberId: string,
  now: number,
  onGroupLogAdvanced: GroupLogListener,
): Promise<void> {
  const { group } = membership;

  await runGroupWrite(
    { db, onGroupLogAdvanced },
    {
      kind: "owner",
      membership,
      now,
      work: async (scope) => {
        const { role, participantId: previousParticipantId } = await readOtherMember(scope.trx, membership, memberId);

        if (previousParticipantId === null) {
          return;
        }

        await setMemberParticipant(scope.trx, group.id, memberId, null);
        await appendLogEntries(scope.trx, group.id, [
          membershipLogEntry(memberId, { op: "upsert", participantId: null, role, previousParticipantId }, scope.log),
        ]);
      },
    },
  );

  log.debug("The owner unlinked a member from its participant.", {
    groupId: group.id,
    ownerId: membership.userId,
    memberId,
  });
}

/**
 * Reads who is behind each linked participant of a group: the display name and the photo of each member account.
 *
 * Read on demand rather than synchronized: a change of display name or photo writes no row of the group log, so a
 * client reads this again to see it.
 *
 * @param groupId - Group whose members are read; the caller checked that the account is a member.
 * @returns The member accounts, in the order of their identifiers.
 */
export async function readMemberProfiles(executor: Executor, groupId: string): Promise<MemberProfile[]> {
  return await listMemberProfiles(executor, groupId);
}
