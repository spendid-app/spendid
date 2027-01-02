import type { Kysely } from "kysely";
import type { Database } from "../../db/schema";
import type { InvitationToken } from "../../models/invitations";
import type { GroupLogListener } from "../../models/group-log";
import type { GroupMembership, MemberLink } from "../../models/memberships";
import { replaceJoinToken } from "../../repositories/groups";
import { createLogger } from "../../utils/logger";
import { newJoinToken } from "./tokens";
import { runGroupWrite } from "./group-writes";
import type { GroupWriteScope } from "./group-writes";
import { appendLogEntries, logEntry } from "./log-entries";

const log = createLogger("groups");

/**
 * Replaces the invitation link of a group within a write of its owner: the previous token no longer leads anywhere.
 *
 * Every member reads the link in the group, so the log gets a `group` row, whose summary names the field and never holds
 * the token. The revision of the group stays: the clients take the link because the `changeSeq` of the group rises.
 *
 * @returns The new token.
 */
export async function replaceInvitation({ trx, groupId, log: context }: GroupWriteScope<MemberLink>): Promise<string> {
  const token = newJoinToken();

  await replaceJoinToken(trx, groupId, token);
  await appendLogEntries(trx, groupId, [
    logEntry("group", groupId, "upsert", context, { fields: ["invitationToken"] }),
  ]);

  return token;
}

/**
 * Replaces the invitation link of a group at the request of its owner.
 *
 * Runs under the group lock, and checks under it that the caller is still the owner: an owner demoted by a transfer
 * in the meantime is refused.
 *
 * @param now - Time of the regeneration, in milliseconds since the epoch.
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
  const token = await runGroupWrite(
    { db, onGroupLogAdvanced },
    {
      kind: "owner",
      membership,
      now,
      work: replaceInvitation,
    },
  );

  log.debug("The invitation link of a group was regenerated.", { groupId: group.id, userId });

  return { token };
}
