import type { Executor } from "../db/schema";

/**
 * Tells whether a token is the invitation link of a group that is not deleted.
 *
 * A regenerated link no longer matches: the group holds only its current token.
 *
 * @param executor - Database or transaction to read from.
 * @param token - Token of the invitation link.
 * @returns Whether a group that is not deleted has this token.
 */
export async function isActiveJoinToken(executor: Executor, token: string): Promise<boolean> {
  const row = await executor
    .selectFrom("groups")
    .select("id")
    .where("join_token", "=", token)
    .where("deleted_at", "is", null)
    .executeTakeFirst();

  return row !== undefined;
}
