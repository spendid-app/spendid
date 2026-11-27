import type { Executor } from "../db/schema";

/**
 * Revokes every session of an account, on every device; the devices registered with them go with them.
 *
 * @param executor - Database or transaction to write to.
 * @param userId - Account whose sessions are revoked.
 * @returns The number of sessions revoked.
 */
export async function deleteUserSessions(executor: Executor, userId: string): Promise<number> {
  const result = await executor.deleteFrom("session").where("user_id", "=", userId).executeTakeFirst();

  return Number(result.numDeletedRows);
}
