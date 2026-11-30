import type { Executor } from "../db/schema";

/**
 * Finds the group whose current invitation link has a token, unless it is deleted.
 *
 * A regenerated link no longer matches: the group holds only its current token.
 *
 * @param token - Token of the invitation link.
 * @returns The identifier of the group, or `undefined` when no group that is not deleted has this token.
 */
export async function findJoinableGroupId(executor: Executor, token: string): Promise<string | undefined> {
  const row = await executor
    .selectFrom("groups")
    .select("id")
    .where("join_token", "=", token)
    .where("deleted_at", "is", null)
    .executeTakeFirst();

  return row?.id;
}
