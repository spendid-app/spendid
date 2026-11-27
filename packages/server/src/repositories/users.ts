import type { Executor } from "../db/schema";

/** Profile columns of an account, all portable between the databases. */
export type ProfileRow = {
  readonly id: string;
  readonly displayName: string;
  readonly locale: string;
};

/**
 * Reads the profile of an account.
 *
 * @param executor - Database or transaction to read from.
 * @param userId - Account to read.
 * @returns The profile, or `undefined` when no account has this identifier.
 */
export async function readProfile(executor: Executor, userId: string): Promise<ProfileRow | undefined> {
  const row = await executor
    .selectFrom("users")
    .select(["id", "display_name", "locale"])
    .where("id", "=", userId)
    .executeTakeFirst();

  if (row === undefined) {
    return undefined;
  }

  return {
    id: row.id,
    displayName: row.display_name,
    locale: row.locale,
  };
}

/**
 * Records that the account asked to be deleted.
 *
 * @param executor - Database or transaction to write to.
 * @param userId - Account to delete.
 * @param requestedAt - Time of the request, in milliseconds since the epoch.
 */
export async function markDeletionRequested(executor: Executor, userId: string, requestedAt: number): Promise<void> {
  await executor.updateTable("users").set({ deletion_requested_at: requestedAt }).where("id", "=", userId).execute();
}

/**
 * Cancels the pending deletion of an account, if it has one.
 *
 * @param executor - Database or transaction to write to.
 * @param userId - Account whose deletion is cancelled.
 * @returns Whether the account had a pending deletion.
 */
export async function clearDeletionRequest(executor: Executor, userId: string): Promise<boolean> {
  const result = await executor
    .updateTable("users")
    .set({ deletion_requested_at: null })
    .where("id", "=", userId)
    .where("deletion_requested_at", "is not", null)
    .executeTakeFirst();

  return result.numUpdatedRows > 0n;
}
