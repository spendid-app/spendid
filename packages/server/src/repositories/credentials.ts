import type { Executor } from "../db/schema";

/** Provider of the row of better-auth's `account` table that holds the password of an account. */
const CREDENTIAL_PROVIDER_ID = "credential";

/**
 * Replaces the password hash of an account, in the credential row that better-auth reads at sign-in.
 *
 * @param userId - Account whose password changes.
 * @param passwordHash - Hash of the new password, in better-auth's format.
 * @param updatedAt - Time of the change.
 * @returns Whether the account has a credential row, which was updated.
 */
export async function replacePasswordHash(
  executor: Executor,
  userId: string,
  passwordHash: string,
  updatedAt: Date,
): Promise<boolean> {
  const result = await executor
    .updateTable("account")
    .set({
      password: passwordHash,
      updated_at: updatedAt.toISOString(),
    })
    .where("user_id", "=", userId)
    .where("provider_id", "=", CREDENTIAL_PROVIDER_ID)
    .executeTakeFirst();

  return result.numUpdatedRows > 0n;
}
