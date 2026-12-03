import type { Kysely } from "kysely";
import type { Database } from "../db/schema";
import { writeTransaction } from "../db/transaction";
import type { InvitationToken } from "../models/invitations";
import type { GroupLogListener } from "../models/group-log";
import type { GroupMembership } from "../models/memberships";
import { replaceJoinToken } from "../repositories/groups";
import { createLogger } from "../utils/logger";
import { newJoinToken } from "../utils/tokens";
import { announceLogAdvance, appendLogEntries, logEntry } from "./log-entries";
import { lockAsOwner } from "./membership-access";

const log = createLogger("groups");

/**
 * Replaces the invitation link of a group: the previous token no longer leads anywhere.
 *
 * Runs under the group lock, and checks under it that the caller is still the owner: an owner demoted by a transfer
 * in the meantime is refused. Every member reads the link in the group, so the revision of the group goes up and the
 * log gets a `group` row, whose summary names the field and never holds the token.
 *
 * @param membership - Membership of the owner.
 * @param now - Time of the regeneration, in milliseconds since the epoch.
 * @param onGroupLogAdvanced - Told after the commit.
 * @returns The token of the new link.
 * @throws {ApiError} `forbidden` when the caller is no longer the owner, `group_deleted` or `not_found` when the
 *   group was deleted or the caller removed in the meantime.
 */
export async function regenerateInvitation(
  db: Kysely<Database>,
  membership: GroupMembership,
  now: number,
  onGroupLogAdvanced: GroupLogListener,
): Promise<InvitationToken> {
  const { group, userId } = membership;
  const token = newJoinToken();
  const lastSeq = await writeTransaction(db, async (trx) => {
    await lockAsOwner(trx, membership);
    await replaceJoinToken(trx, group.id, token);

    return await appendLogEntries(trx, group.id, [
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

  log.debug("The invitation link of a group was regenerated.", {
    groupId: group.id,
    userId,
  });
  announceLogAdvance(onGroupLogAdvanced, group.id, lastSeq);

  return { token };
}
