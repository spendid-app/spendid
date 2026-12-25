import type { MemberRole } from "@spendid/shared";
import type { Kysely, Transaction } from "kysely";
import type { Database } from "../../db/schema";
import type { GroupLogListener } from "../../models/group-log";
import type { Group } from "../../models/groups";
import type { Invitation, InvitationJoin } from "../../models/invitations";
import { countMembers, isMember } from "../../repositories/membership-reads";
import { insertMembership } from "../../repositories/membership-writes";
import { countParticipants, isParticipantNameTaken } from "../../repositories/participant-reads";
import { insertParticipants } from "../../repositories/participant-writes";
import { ApiError } from "../../utils/errors";
import { createLogger } from "../../utils/logger";
import { runGroupWrite } from "./group-writes";
import { readMemberGroup } from "./groups";
import { appendLogEntries, logEntry } from "./log-entries";
import { membershipLogEntry } from "./membership-log";
import { assertClaimable } from "./participant-claim";

const log = createLogger("groups");

/** Limits that joining a group respects. */
export type JoinLimits = {
  /** Largest number of participants of a group, archived ones included, and of member accounts. */
  readonly participantsPerGroup: number;
};

/** Participant that an account joining a group gets linked to. */
type ChosenParticipant = {
  readonly id: string;
  /** Whether the join created it, rather than claiming an existing one. */
  readonly created: boolean;
};

async function assertNotMember(trx: Transaction<Database>, groupId: string, userId: string): Promise<void> {
  if (await isMember(trx, groupId, userId)) {
    throw new ApiError("already_member", "The account is already a member of the group.");
  }
}

/**
 * Refuses one member more than a group may have participants.
 *
 * The limit of participants does not bound the members who are none of them, whom a leaked link could add without end.
 */
function assertRoomForMember(memberCount: number, limits: JoinLimits): void {
  if (memberCount >= limits.participantsPerGroup) {
    throw new ApiError("limit_reached", "The group already has the maximum number of members.");
  }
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

  const id = Bun.randomUUIDv7();

  await insertParticipants(trx, groupId, [{ id, name }]);

  return { id, created: true };
}

/** Claims or creates the participant of a join, `null` for an account that is none of them. */
async function chooseParticipant(
  trx: Transaction<Database>,
  groupId: string,
  choice: InvitationJoin,
  limits: JoinLimits,
): Promise<ChosenParticipant | null> {
  if (choice.participantId !== undefined) {
    await assertClaimable(trx, groupId, choice.participantId);

    return { id: choice.participantId, created: false };
  }

  if (choice.newParticipantName !== undefined) {
    return await createParticipant(trx, groupId, choice.newParticipantName, limits);
  }

  return null;
}

/**
 * Joins a group through its invitation link, claiming a participant, creating one, or being none of them.
 *
 * Runs under the group lock: two accounts that claim the same participant at once are served one after the other,
 * and the second gets `participant_taken`. The first account to join a group without any member becomes its owner,
 * whether the group was emptied by departures or by deleted accounts.
 *
 * @param choice - Participant it claims, name of the one it creates, or that it is none of them.
 * @param now - Time of the join, in milliseconds since the epoch.
 * @param onGroupLogAdvanced - Told after the commit, the new member included.
 * @returns The group as the new member sees it.
 * @throws {ApiError} `not_found` when the link was revoked or the group deleted or erased in the meantime, `already_member`,
 *   `invalid_request` for a participant of another group, `participant_taken` for an archived or claimed
 *   participant, `name_taken` for a participant to create, `limit_reached` for one participant or one member too many.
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
  const group = await runGroupWrite(
    { db, onGroupLogAdvanced },
    {
      kind: "invitation",
      invitation,
      userId,
      now,
      work: async (scope) => {
        const { trx } = scope;

        await assertNotMember(trx, groupId, userId);

        const memberCount = await countMembers(trx, groupId);

        assertRoomForMember(memberCount, limits);

        const participant = await chooseParticipant(trx, groupId, choice, limits);
        const participantId = participant?.id ?? null;
        const role: MemberRole = memberCount === 0 ? "owner" : "member";

        await insertMembership(trx, { groupId, userId, participantId, role, joinedAt: now });

        await appendLogEntries(trx, groupId, [
          ...(participant?.created === true ? [logEntry("participant", participant.id, "upsert", scope.log)] : []),
          membershipLogEntry(userId, { op: "upsert", participantId, role }, scope.log),
        ]);

        return await readMemberGroup(trx, groupId, userId);
      },
    },
  );

  log.debug("An account joined a group.", {
    groupId,
    userId,
    participantId: group.participantId,
    claimed: choice.participantId !== undefined,
  });

  return group;
}
