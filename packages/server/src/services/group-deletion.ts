import type { Kysely } from "kysely";
import type { Database } from "../db/schema";
import type { GroupLogListener } from "../models/group-log";
import type { GroupMembership } from "../models/memberships";
import { markGroupDeleted } from "../repositories/groups";
import { createLogger } from "../utils/logger";
import { runGroupWrite } from "./group-writes";
import { appendLogEntries, logEntry } from "./log-entries";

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

  await runGroupWrite(
    {
      db,
      onGroupLogAdvanced,
    },
    {
      kind: "owner",
      membership,
      now,
      work: async (scope) => {
        await markGroupDeleted(scope.trx, group.id, now);
        await appendLogEntries(scope.trx, group.id, [logEntry("group", group.id, "delete", scope.log)]);
      },
    },
  );

  log.debug("A group was deleted.", {
    groupId: group.id,
    userId,
  });
}
