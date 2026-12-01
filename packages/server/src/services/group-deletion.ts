import type { Kysely } from "kysely";
import type { Database } from "../db/schema";
import { writeTransaction } from "../db/transaction";
import type { GroupMembership } from "../models/memberships";
import { markGroupDeleted } from "../repositories/groups";
import { appendLogEntries, logEntry } from "./log-entries";
import { lockAsOwner } from "./membership-access";

/**
 * Deletes a group logically, for every member.
 *
 * Its data and its memberships stay, so that its former members get 410 `group_deleted` on it from then on, while an
 * account removed before the deletion keeps getting 404. The deletion writes a `group` log row.
 *
 * @param membership - Membership of the owner.
 * @param now - Time of the deletion, in milliseconds since the epoch.
 */
export async function deleteGroup(db: Kysely<Database>, membership: GroupMembership, now: number): Promise<void> {
  const { group, userId } = membership;

  await writeTransaction(db, async (trx) => {
    await lockAsOwner(trx, membership);
    await markGroupDeleted(trx, group.id, now);
    await appendLogEntries(trx, group.id, [
      logEntry("group", group.id, "delete", {
        actorUserId: userId,
        now,
      }),
    ]);
  });
}
