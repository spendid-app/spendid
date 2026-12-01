import type { MemberRole } from "@spendid/shared";
import type { Kysely, Transaction } from "kysely";
import type { Database } from "../db/schema";
import { writeTransaction } from "../db/transaction";
import type { Group } from "../models/groups";
import type { InvitationJoin, InvitationPreview, InvitationToken } from "../models/invitations";
import { lockGroup } from "../repositories/change-log";
import { findJoinableGroupId, readGroupTitle, replaceJoinToken } from "../repositories/groups";
import { countMembers, insertMembership, isMember } from "../repositories/memberships";
import {
  countParticipants,
  insertParticipant,
  isParticipantNameTaken,
  listClaimableParticipants,
  readClaimState,
} from "../repositories/participants";
import { ApiError } from "../utils/errors";
import { newJoinToken } from "../utils/tokens";
import { readMemberGroup } from "./groups";
import { lockAsOwner } from "./memberships";
import type { GroupMembership } from "./memberships";
import { appendLogEntries, logEntry } from "./log-entries";
import type { LogContext } from "./log-entries";

/** Group that an invitation link lets an account preview and join. */
export type Invitation = {
  readonly groupId: string;
  /** Token of the link, as the path gave it. */
  readonly token: string;
};

/** Limits that joining a group respects. */
export type JoinLimits = {
  /** Largest number of participants of a group, archived ones included. */
  readonly participantsPerGroup: number;
};

/** Participant that an account joining a group gets linked to. */
type ChosenParticipant = {
  readonly id: string;
  /** Whether the join created it, rather than claiming an existing one. */
  readonly created: boolean;
};

function notFoundError(): ApiError {
  return new ApiError("not_found", "The invitation link does not exist or was revoked.");
}

/**
 * Resolves the token of an invitation link to its group.
 *
 * An unknown token, a revoked one and the token of a deleted group answer the same 404, so that a revoked link
 * cannot be told from one that never existed.
 *
 * @param token - Token of the invitation link, as the path gives it.
 * @returns The invitation.
 * @throws {ApiError} `not_found` when no group that is not deleted has this token as its current link.
 */
export async function readInvitation(db: Kysely<Database>, token: string): Promise<Invitation> {
  const groupId = await findJoinableGroupId(db, token);

  if (groupId === undefined) {
    throw notFoundError();
  }

  return {
    groupId,
    token,
  };
}

/**
 * Shows what an invitation link leads to: the title of the group and the participants that can be claimed.
 *
 * @param invitation - Invitation resolved from the token.
 * @returns The preview.
 * @throws {ApiError} `not_found` when the group no longer exists.
 */
export async function previewInvitation(db: Kysely<Database>, invitation: Invitation): Promise<InvitationPreview> {
  const title = await readGroupTitle(db, invitation.groupId);

  if (title === undefined) {
    throw notFoundError();
  }

  return {
    title,
    participants: await listClaimableParticipants(db, invitation.groupId),
  };
}

/** Checks, under the lock, that the link still leads to the group and that the account is not a member yet. */
async function assertCanJoin(trx: Transaction<Database>, invitation: Invitation, userId: string): Promise<void> {
  if ((await findJoinableGroupId(trx, invitation.token)) !== invitation.groupId) {
    throw notFoundError();
  }

  if (await isMember(trx, invitation.groupId, userId)) {
    throw new ApiError("already_member", "The account is already a member of the group.");
  }
}

async function claimParticipant(
  trx: Transaction<Database>,
  groupId: string,
  participantId: string,
): Promise<ChosenParticipant> {
  const state = await readClaimState(trx, groupId, participantId);

  if (state === undefined) {
    throw new ApiError("invalid_request", "The participant does not belong to the group.");
  }

  if (state.archived || state.linked) {
    throw new ApiError("participant_taken", "The participant is already linked to another account.");
  }

  return {
    id: participantId,
    created: false,
  };
}

async function createParticipant(
  trx: Transaction<Database>,
  groupId: string,
  name: string,
  limits: JoinLimits,
): Promise<ChosenParticipant> {
  if ((await countParticipants(trx, groupId)) >= limits.participantsPerGroup) {
    throw new ApiError("limit_reached", "The group already has the maximum number of participants.");
  }

  if (await isParticipantNameTaken(trx, groupId, name)) {
    throw new ApiError("name_taken", "A participant of the group already has this name.");
  }

  const participant: ChosenParticipant = {
    id: Bun.randomUUIDv7(),
    created: true,
  };

  await insertParticipant(trx, {
    id: participant.id,
    groupId,
    name,
  });

  return participant;
}

async function chooseParticipant(
  trx: Transaction<Database>,
  groupId: string,
  choice: InvitationJoin,
  limits: JoinLimits,
): Promise<ChosenParticipant> {
  if (choice.participantId !== undefined) {
    return await claimParticipant(trx, groupId, choice.participantId);
  }

  if (choice.newParticipantName !== undefined) {
    return await createParticipant(trx, groupId, choice.newParticipantName, limits);
  }

  throw new ApiError("invalid_request", "The join must give either participantId or newParticipantName.");
}

/** Links the account to its participant; the first account of a group without members becomes its owner. */
async function addMember(
  trx: Transaction<Database>,
  groupId: string,
  userId: string,
  participantId: string,
  now: number,
): Promise<MemberRole> {
  const role: MemberRole = (await countMembers(trx, groupId)) === 0 ? "owner" : "member";

  await insertMembership(trx, {
    groupId,
    userId,
    participantId,
    role,
    joinedAt: now,
  });

  return role;
}

/**
 * Joins a group through its invitation link, claiming a participant or creating one.
 *
 * Runs under the group lock: two accounts that claim the same participant at once are served one after the other,
 * and the second gets `participant_taken`. The first account to join a group without any member becomes its owner,
 * whether the group was emptied by departures or by deleted accounts.
 *
 * @param invitation - Invitation resolved from the token.
 * @param userId - Account that joins.
 * @param choice - Participant it claims, or name of the one it creates.
 * @param limits - Limits of the instance.
 * @param now - Time of the join, in milliseconds since the epoch.
 * @returns The group as the new member sees it.
 * @throws {ApiError} `not_found` when the link was revoked or the group deleted in the meantime, `already_member`,
 *   `invalid_request` for a participant of another group, `participant_taken` for an archived or claimed
 *   participant, `name_taken` and `limit_reached` for a participant to create.
 */
export async function joinGroup(
  db: Kysely<Database>,
  invitation: Invitation,
  userId: string,
  choice: InvitationJoin,
  limits: JoinLimits,
  now: number,
): Promise<Group> {
  const { groupId } = invitation;
  const context: LogContext = {
    actorUserId: userId,
    now,
  };

  return await writeTransaction(db, async (trx) => {
    await lockGroup(trx, groupId);
    await assertCanJoin(trx, invitation, userId);

    const participant = await chooseParticipant(trx, groupId, choice, limits);
    const role = await addMember(trx, groupId, userId, participant.id, now);

    await appendLogEntries(trx, groupId, [
      ...(participant.created ? [logEntry("participant", participant.id, "upsert", context)] : []),
      logEntry("membership", userId, "upsert", context, {
        participantId: participant.id,
        role,
      }),
    ]);

    return await readMemberGroup(trx, groupId, userId);
  });
}

/**
 * Replaces the invitation link of a group: the previous token no longer leads anywhere.
 *
 * Runs under the group lock, and checks under it that the caller is still the owner: an owner demoted by a transfer
 * in the meantime is refused. Every member reads the link in the group, so the revision of the group goes up and the
 * log gets a `group` row, whose summary names the field and never holds the token.
 *
 * @param membership - Membership of the owner.
 * @param now - Time of the regeneration, in milliseconds since the epoch.
 * @returns The token of the new link.
 * @throws {ApiError} `forbidden` when the caller is no longer the owner, `group_deleted` or `not_found` when the
 *   group was deleted or the caller removed in the meantime.
 */
export async function regenerateInvitation(
  db: Kysely<Database>,
  membership: GroupMembership,
  now: number,
): Promise<InvitationToken> {
  const { group, userId } = membership;
  const token = newJoinToken();

  await writeTransaction(db, async (trx) => {
    await lockAsOwner(trx, membership);
    await replaceJoinToken(trx, group.id, token);
    await appendLogEntries(trx, group.id, [
      logEntry(
        "group",
        group.id,
        "upsert",
        {
          actorUserId: userId,
          now,
        },
        { fields: ["invitationToken"] },
      ),
    ]);
  });

  return { token };
}
