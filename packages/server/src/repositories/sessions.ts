import type { Executor } from "../db/schema";

/**
 * Revokes every session of an account, on every device; the devices registered with them go with them.
 *
 * @param userId - Account whose sessions are revoked.
 * @returns The number of sessions revoked.
 */
export async function deleteUserSessions(executor: Executor, userId: string): Promise<number> {
  const result = await executor.deleteFrom("session").where("user_id", "=", userId).executeTakeFirst();

  return Number(result.numDeletedRows);
}

/**
 * Reads when a session expires.
 *
 * @param sessionId - Session to read.
 * @returns Its expiry in milliseconds since the epoch, or `undefined` once it was revoked.
 */
export async function readSessionExpiry(executor: Executor, sessionId: string): Promise<number | undefined> {
  const row = await executor.selectFrom("session").select("expires_at").where("id", "=", sessionId).executeTakeFirst();

  return row === undefined ? undefined : new Date(row.expires_at).getTime();
}
