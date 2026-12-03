import type { Kysely } from "kysely";
import type { Database } from "../db/schema";
import { writeTransaction } from "../db/transaction";
import type { GroupLogListener } from "../models/group-log";
import type { GroupMembership } from "../models/memberships";
import { markGroupDeleted } from "../repositories/groups";
import { createLogger } from "../utils/logger";
import { announceLogAdvance, appendLogEntries, logEntry } from "./log-entries";
import { lockAsOwner } from "./membership-access";

const log = createLogger("groups");

/**
 * Deletes a group logically, for every member.
 *
 * Its data and its memberships stay, so that its former members get 410 `group_deleted` on it from then on, while an
 * account removed before the deletion keeps getting 404. The deletion writes a `group` log row.
 *
 * @param membership - Membership of the owner.
 * @param now - Time of the deletion, in milliseconds since the epoch.
 * @param onGroupLogAdvanced - Told after the commit; the memberships stay, so every former member hears of it.
 */
export async function deleteGroup(
  db: Kysely<Database>,
  membership: GroupMembership,
  now: number,
  onGroupLogAdvanced: GroupLogListener,
): Promise<void> {
  const { group, userId } = membership;
  const lastSeq = await writeTransaction(db, async (trx) => {
    await lockAsOwner(trx, membership);
    await markGroupDeleted(trx, group.id, now);

    return await appendLogEntries(trx, group.id, [
      logEntry("group", group.id, "delete", {
        actorUserId: userId,
        now,
      }),
    ]);
  });

  log.debug("A group was deleted.", {
    groupId: group.id,
    userId,
  });
  announceLogAdvance(onGroupLogAdvanced, group.id, lastSeq);
}
