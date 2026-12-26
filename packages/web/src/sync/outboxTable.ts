import type { LocalDatabase } from "./database";
import { Outbox } from "./outbox";

/** Reads the outbox of a group. */
export async function readOutbox(database: LocalDatabase, groupId: string): Promise<Outbox> {
  return new Outbox(groupId, await database.outbox.where("groupId").equals(groupId).sortBy("order"));
}

/**
 * Reads the outbox of a group, changes it, and writes it back, inside the transaction of the caller.
 *
 * @param database - The local database.
 * @param groupId - The group.
 * @param change - Changes the outbox.
 * @returns What the change returns.
 */
export async function changeOutbox<T>(
  database: LocalDatabase,
  groupId: string,
  change: (outbox: Outbox) => T,
): Promise<T> {
  const outbox = await readOutbox(database, groupId);
  const result = change(outbox);
  await database.outbox.bulkDelete([...outbox.removedOrders]);
  await database.outbox.bulkPut([...outbox.entries]);

  return result;
}
