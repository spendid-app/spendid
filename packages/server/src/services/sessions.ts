import type { Kysely } from "kysely";
import type { Database } from "../db/schema";
import { listSessionExpiries, readSessionExpiry } from "../repositories/sessions";

/**
 * Tells whether a session is still valid: neither revoked nor expired.
 *
 * @param sessionId - Session to check.
 * @param now - Current time, in milliseconds since the epoch.
 */
export async function isSessionLive(db: Kysely<Database>, sessionId: string, now: number): Promise<boolean> {
  const expiresAt = await readSessionExpiry(db, sessionId);

  return expiresAt !== undefined && expiresAt > now;
}

/**
 * Lists the sessions of an account that are still valid: neither revoked nor expired.
 *
 * @param userId - Account whose sessions are read.
 * @param now - Current time, in milliseconds since the epoch.
 * @returns The identifiers of its live sessions.
 */
export async function liveSessionIdsOf(db: Kysely<Database>, userId: string, now: number): Promise<Set<string>> {
  const sessions = await listSessionExpiries(db, userId);

  return new Set(sessions.filter((session) => session.expiresAt > now).map((session) => session.id));
}
