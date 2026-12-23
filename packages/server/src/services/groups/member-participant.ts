import type { Kysely } from "kysely";
import type { Database } from "../../db/schema";
import type { GroupLogListener } from "../../models/group-log";
import type { GroupMembership } from "../../models/memberships";
import { setMemberParticipant } from "../../repositories/membership-writes";
import { createLogger } from "../../utils/logger";
import type { EpochMs } from "../../utils/time";
import { runGroupWrite } from "./group-writes";
import { appendLogEntries } from "./log-entries";
import { membershipLogEntry } from "./membership-log";
import { assertClaimable } from "./participant-claim";

const log = createLogger("groups");

/**
 * Links a member to a participant of the group, in place of the one it was linked to if any, or to none.
 *
 * Runs under the group lock: two accounts that claim the same participant at once are served one after the other, and
 * the second gets `participant_taken`. The former participant stays in the group, unchanged, linked to no account. A
 * link that already stands writes nothing.
 *
 * @param participantId - Active participant linked to no account, `null` to unlink the member.
 * @param now - Time of the change, in milliseconds since the epoch.
 * @param onGroupLogAdvanced - Told after the commit when the link changed.
 * @throws {ApiError} `invalid_request` for a participant of another group, `participant_taken` for an archived one or
 *   one linked to another account.
 */
export async function changeMemberParticipant(
  db: Kysely<Database>,
  membership: GroupMembership,
  participantId: string | null,
  now: EpochMs,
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
        const { role, participantId: previousParticipantId } = scope.link;

        if (participantId === previousParticipantId) {
          return;
        }

        if (participantId !== null) {
          await assertClaimable(scope.trx, group.id, participantId);
        }

        await setMemberParticipant(scope.trx, group.id, userId, participantId);
        await appendLogEntries(scope.trx, group.id, [
          membershipLogEntry(userId, { op: "upsert", participantId, role, previousParticipantId }, scope.log),
        ]);
      },
    },
  );

  log.debug("A member changed the participant linked to its account.", { groupId: group.id, userId, participantId });
}
