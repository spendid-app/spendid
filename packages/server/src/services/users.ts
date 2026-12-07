import type { Kysely } from "kysely";
import type { Database } from "../db/schema";
import { writeTransaction } from "../db/transaction";
import { avatarPath } from "../models/users";
import type { User, UserUpdate } from "../models/users";
import { deleteUserSessions } from "../repositories/sessions";
import { clearDeletionRequest, markDeletionRequested, readProfile } from "../repositories/users";
import { ApiError } from "../utils/errors";
import { createLogger } from "../utils/logger";
import type { UserStreams } from "../utils/user-streams";

const log = createLogger("accounts");

type AccountFields = {
  /** Display name, better-auth's `name`. */
  readonly name?: string;
  readonly locale?: string;
};

/** Writes the columns of an account that better-auth owns. */
export type AccountWriter = (userId: string, fields: AccountFields) => Promise<void>;

/**
 * Reads the profile of the signed-in account.
 *
 * @param userId - Signed-in account.
 * @throws {ApiError} `unauthenticated` when the account no longer exists.
 */
export async function getProfile(db: Kysely<Database>, userId: string): Promise<User> {
  const profile = await readProfile(db, userId);

  if (profile === undefined) {
    throw new ApiError("unauthenticated", "The account of this session no longer exists.");
  }

  return {
    id: profile.id,
    displayName: profile.displayName,
    locale: profile.locale,
    avatarUrl: profile.avatarKey === null ? null : avatarPath(profile.id),
  };
}

/**
 * Changes the display name or the language of the signed-in account, outside any group log.
 *
 * @param db - Database to read the profile back from.
 * @param writeAccount - Writes the changed columns.
 * @param userId - Signed-in account.
 * @param update - Validated change, with at least one field.
 * @returns The profile after the change.
 * @throws {ApiError} `unauthenticated` when the account no longer exists.
 */
export async function updateProfile(
  db: Kysely<Database>,
  writeAccount: AccountWriter,
  userId: string,
  update: UserUpdate,
): Promise<User> {
  await writeAccount(userId, {
    ...(update.displayName === undefined ? {} : { name: update.displayName }),
    ...(update.locale === undefined ? {} : { locale: update.locale }),
  });

  log.debug("The profile of an account was updated.", {
    userId,
    fields: Object.keys(update),
  });

  return await getProfile(db, userId);
}

/**
 * Records the deletion request of an account and revokes every one of its sessions, in one transaction.
 *
 * Every device is signed out at once, and its event stream ended in the background after the commit; only a new
 * sign-in before the end of the delay cancels the request.
 *
 * @param streams - Open event streams, where those of the account are ended.
 * @param userId - Account to delete.
 * @param requestedAt - Time of the request, in milliseconds since the epoch.
 */
export async function requestAccountDeletion(
  db: Kysely<Database>,
  streams: Pick<UserStreams, "endAccount">,
  userId: string,
  requestedAt: number,
): Promise<void> {
  await writeTransaction(db, async (trx) => {
    await markDeletionRequested(trx, userId, requestedAt);
    await deleteUserSessions(trx, userId);
  });

  log.debug("The deletion of an account was requested; its sessions are revoked.", {
    userId,
    endedStreams: streams.endAccount(userId),
  });
}

/**
 * Cancels the pending deletion of an account after it signed in again.
 *
 * @param userId - Account that signed in.
 * @returns Whether a pending deletion was cancelled.
 */
export async function cancelAccountDeletion(db: Kysely<Database>, userId: string): Promise<boolean> {
  return await clearDeletionRequest(db, userId);
}
