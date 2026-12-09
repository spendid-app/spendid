import type { LogEntry } from "../repositories/change-log";
import { insertGroupIfAbsent } from "../repositories/groups";
import type { NewGroup } from "../repositories/groups";
import { newJoinToken } from "../utils/tokens";
import type { GroupWriteScope } from "./group-writes";
import { logEntry } from "./log-entries";
import type { LogContext } from "./log-entries";

/** Settings of a group that a creation or an import writes. */
export type NewGroupSettings = Pick<NewGroup, "title" | "description" | "icon" | "currency">;

/**
 * Inserts the group that the write creates, under its identifier, and locks it once inserted.
 *
 * @param scope - Scope of the write of a new group, which holds its identifier.
 * @param settings - Settings of the group.
 * @param userId - Account that creates the group.
 * @param now - Time of the creation, in milliseconds since the epoch.
 * @returns Whether the group was inserted and locked; `false` when its identifier was already taken, which the caller
 *   answers as it needs to.
 */
export async function insertNewGroup(
  scope: GroupWriteScope<undefined>,
  settings: NewGroupSettings,
  userId: string,
  now: number,
): Promise<boolean> {
  const { trx, groupId } = scope;
  const inserted = await insertGroupIfAbsent(trx, {
    id: groupId,
    ...settings,
    joinToken: newJoinToken(),
    createdBy: userId,
    createdAt: now,
  });

  if (inserted) {
    await scope.lockNewGroup();
  }

  return inserted;
}

/** Log rows that write each of some entities of one kind. */
export function upsertEntries(
  entity: LogEntry["entity"],
  entityIds: readonly string[],
  context: LogContext,
): LogEntry[] {
  return entityIds.map((entityId) => logEntry(entity, entityId, "upsert", context));
}

/** Log row of the membership of the owner of a new group, linked to its participant. */
export function ownerMembershipEntry(userId: string, participantId: string, context: LogContext): LogEntry {
  return logEntry("membership", userId, "upsert", context, { participantId, role: "owner" });
}
