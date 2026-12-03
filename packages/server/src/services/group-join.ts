import type { MemberRole } from "@spendid/shared";
import type { Kysely, Transaction } from "kysely";
import type { Database } from "../db/schema";
import { writeTransaction } from "../db/transaction";
import type { GroupLogListener } from "../models/group-log";
import type { Group } from "../models/groups";
import type { Invitation, InvitationJoin } from "../models/invitations";
import { lockGroupIfPresent } from "../repositories/change-log";
import { findJoinableGroupId } from "../repositories/groups";
import { countMembers, isMember } from "../repositories/membership-reads";
import { insertMembership } from "../repositories/membership-writes";
import { countParticipants, isParticipantNameTaken, readClaimState } from "../repositories/participant-reads";
import { insertParticipant } from "../repositories/participant-writes";
import { ApiError } from "../utils/errors";
import { createLogger } from "../utils/logger";
import { readMemberGroup } from "./groups";
import { notFoundError } from "./invitations";
import { announceLogAdvance, appendLogEntries, logEntry } from "./log-entries";
import type { LogContext } from "./log-entries";

const log = createLogger("groups");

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
 * @param onGroupLogAdvanced - Told after the commit, the new member included.
 * @returns The group as the new member sees it.
 * @throws {ApiError} `not_found` when the link was revoked or the group deleted or erased in the meantime, `already_member`,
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
  onGroupLogAdvanced: GroupLogListener,
): Promise<Group> {
  const { groupId } = invitation;
  const context: LogContext = {
    actorUserId: userId,
    now,
  };
  const [group, lastSeq] = await writeTransaction(db, async (trx): Promise<[Group, number | undefined]> => {
    if (!(await lockGroupIfPresent(trx, groupId))) {
      throw notFoundError();
    }

    await assertCanJoin(trx, invitation, userId);

    const participant = await chooseParticipant(trx, groupId, choice, limits);
    const role = await addMember(trx, groupId, userId, participant.id, now);

    const seq = await appendLogEntries(trx, groupId, [
      ...(participant.created ? [logEntry("participant", participant.id, "upsert", context)] : []),
      logEntry("membership", userId, "upsert", context, {
        participantId: participant.id,
        role,
      }),
    ]);

    return [await readMemberGroup(trx, groupId, userId), seq];
  });

  log.debug("An account joined a group.", {
    groupId,
    userId,
    participantId: group.participantId,
    claimed: choice.participantId !== undefined,
  });
  announceLogAdvance(onGroupLogAdvanced, groupId, lastSeq);

  return group;
}
