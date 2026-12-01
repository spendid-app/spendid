import type { Kysely } from "kysely";
import type { Database } from "../db/schema";
import { writeTransaction } from "../db/transaction";
import type { GroupMembership } from "../models/memberships";
import { setMembershipArchived } from "../repositories/membership-writes";

/**
 * Archives or unarchives a group for the caller only: the other members see no change.
 *
 * The archive is outside the group log: it takes no lock, writes no log row and leaves the number of the group as it
 * is, so no member is told to synchronize.
 *
 * @param membership - Membership of the caller.
 * @param archived - Whether the group is archived for the caller.
 */
export async function archiveGroup(
  db: Kysely<Database>,
  membership: GroupMembership,
  archived: boolean,
): Promise<void> {
  await writeTransaction(db, async (trx) => {
    await setMembershipArchived(trx, membership.group.id, membership.userId, archived);
  });
}
