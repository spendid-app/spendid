import type { Kysely } from "kysely";
import type { Database } from "../db/schema";
import { writeTransaction } from "../db/transaction";
import type { InvitationToken } from "../models/invitations";
import type { GroupMembership } from "../models/memberships";
import { replaceJoinToken } from "../repositories/groups";
import { newJoinToken } from "../utils/tokens";
import { appendLogEntries, logEntry } from "./log-entries";
import { lockAsOwner } from "./membership-access";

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
