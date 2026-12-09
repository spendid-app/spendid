import type { Executor } from "../db/schema";
import type { EpochMs } from "../utils/time";

/** Revokes every session of an account, on every device; the devices registered with them go with them. */
export async function deleteUserSessions(executor: Executor, userId: string): Promise<number> {
  const result = await executor.deleteFrom("session").where("user_id", "=", userId).executeTakeFirst();

  return Number(result.numDeletedRows);
}

/**
 * Reads when a session expires.
 *
 * @returns Its expiry in milliseconds since the epoch, or `undefined` once it was revoked.
 */
export async function readSessionExpiry(executor: Executor, sessionId: string): Promise<number | undefined> {
  const row = await executor.selectFrom("session").select("expires_at").where("id", "=", sessionId).executeTakeFirst();

  return row === undefined ? undefined : new Date(row.expires_at).getTime();
}

/** Session of an account and when it expires. */
type SessionExpiry = {
  readonly id: string;
  readonly expiresAt: EpochMs;
};

/** Lists the sessions of an account with their expiry, expired ones included. */
export async function listSessionExpiries(executor: Executor, userId: string): Promise<SessionExpiry[]> {
  const rows = await executor
    .selectFrom("session")
    .select(["id", "expires_at"])
    .where("user_id", "=", userId)
    .execute();

  return rows.map((row) => ({ id: row.id, expiresAt: new Date(row.expires_at).getTime() }));
}
