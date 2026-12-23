import { sql } from "kysely";
import type { Transaction } from "kysely";
import type { Database, Executor } from "../db/schema";
import type { EpochMs } from "../utils/time";

/** Profile columns of an account, all portable between the databases. */
export type ProfileRow = {
  readonly id: string;
  readonly displayName: string;
  readonly email: string;
  readonly locale: string;
  /** Key of the file of the profile photo, `null` without one. */
  readonly avatarKey: string | null;
};

/**
 * Reads the profile of an account.
 *
 * @returns The profile, or `undefined` when no account has this identifier.
 */
export async function readProfile(executor: Executor, userId: string): Promise<ProfileRow | undefined> {
  const row = await executor
    .selectFrom("users")
    .select(["id", "display_name", "email", "locale", "avatar_key"])
    .where("id", "=", userId)
    .executeTakeFirst();

  if (row === undefined) {
    return undefined;
  }

  return {
    id: row.id,
    displayName: row.display_name,
    email: row.email,
    locale: row.locale,
    avatarKey: row.avatar_key,
  };
}

/** Columns of an account that its export holds. */
export type AccountDetails = {
  readonly displayName: string;
  readonly email: string;
  readonly locale: string;
  readonly createdAt: EpochMs;
};

/**
 * Reads what the export of an account holds of its profile.
 *
 * @returns Its details, or `undefined` when no account has this identifier.
 */
export async function readAccountDetails(executor: Executor, userId: string): Promise<AccountDetails | undefined> {
  const row = await executor
    .selectFrom("users")
    .select(["display_name", "email", "locale", "created_at"])
    .where("id", "=", userId)
    .executeTakeFirst();

  if (row === undefined) {
    return undefined;
  }

  return {
    displayName: row.display_name,
    email: row.email,
    locale: row.locale,
    createdAt: new Date(row.created_at).getTime(),
  };
}

/**
 * Takes the write lock of an account, before a write that counts what the account holds.
 *
 * On PostgreSQL the account row stays locked until the transaction ends, so that two such writes run one after the
 * other; on SQLite the transaction already holds the only write lock, and the same statement runs there too.
 */
export async function lockAccount(trx: Transaction<Database>, userId: string): Promise<void> {
  await trx
    .updateTable("users")
    .set({ display_name: sql<string>`display_name` })
    .where("id", "=", userId)
    .execute();
}

/**
 * Records that the account asked to be deleted.
 *
 * @param requestedAt - Time of the request, in milliseconds since the epoch.
 */
export async function markDeletionRequested(executor: Executor, userId: string, requestedAt: number): Promise<void> {
  await executor.updateTable("users").set({ deletion_requested_at: requestedAt }).where("id", "=", userId).execute();
}

/**
 * Cancels the pending deletion of an account, if it has one.
 *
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

/** Profile photo of an account before a change, when the account exists. */
export type PreviousAvatar = {
  /** Key of the file of the photo replaced or removed, `null` when the account had none. */
  readonly key: string | null;
};

/**
 * Sets or clears the profile photo of an account, and tells which one it replaces.
 *
 * The row of the account is locked first, so that two changes at the same time each get back the key the other one
 * wrote, and no file is left without a row.
 *
 * @param trx - Write transaction of the caller, which deletes the previous file after the commit.
 * @param key - Key of the new file, `null` to remove the photo.
 * @returns The previous photo, or `undefined` when no account has this identifier.
 */
export async function swapAvatarKey(
  trx: Transaction<Database>,
  userId: string,
  key: string | null,
): Promise<PreviousAvatar | undefined> {
  await trx
    .updateTable("users")
    .set({ avatar_key: sql<string | null>`avatar_key` })
    .where("id", "=", userId)
    .execute();

  const row = await trx.selectFrom("users").select("avatar_key").where("id", "=", userId).executeTakeFirst();

  if (row === undefined) {
    return undefined;
  }

  await trx.updateTable("users").set({ avatar_key: key }).where("id", "=", userId).execute();

  return { key: row.avatar_key };
}

/**
 * Reads the display names of accounts.
 *
 * @returns The name of each account that exists, by account.
 */
export async function readDisplayNames(executor: Executor, userIds: readonly string[]): Promise<Map<string, string>> {
  if (userIds.length === 0) {
    return new Map();
  }

  const rows = await executor.selectFrom("users").select(["id", "display_name"]).where("id", "in", userIds).execute();

  return new Map(rows.map((row) => [row.id, row.display_name]));
}

/**
 * Lists the accounts whose deletion was requested at or before a time.
 *
 * @param requestedBefore - Latest time of a request that is due, in milliseconds since the epoch.
 * @returns Their identifiers, in order.
 */
export async function listAccountsDueForDeletion(executor: Executor, requestedBefore: number): Promise<string[]> {
  const rows = await executor
    .selectFrom("users")
    .select("id")
    .where("deletion_requested_at", "<=", requestedBefore)
    .orderBy("id")
    .execute();

  return rows.map((row) => row.id);
}

/**
 * Tells whether the deletion of an account is still requested, at or before a time.
 *
 * @param requestedBefore - Latest time of a request that is due, in milliseconds since the epoch.
 * @returns `false` for an account that signed in again since, or that no longer exists.
 */
export async function isDeletionDue(executor: Executor, userId: string, requestedBefore: number): Promise<boolean> {
  const row = await executor
    .selectFrom("users")
    .select("id")
    .where("id", "=", userId)
    .where("deletion_requested_at", "<=", requestedBefore)
    .executeTakeFirst();

  return row !== undefined;
}

/** Deletes an account, with its sessions, credentials, devices, memberships and payment methods, which cascade. */
export async function deleteAccount(executor: Executor, userId: string): Promise<void> {
  await executor.deleteFrom("users").where("id", "=", userId).execute();
}

/**
 * Finds the account of an e-mail address, as better-auth stores it: in lowercase.
 *
 * @param email - Address of the account, in any case.
 * @returns The identifier of the account, or `undefined` when no account has this address.
 */
export async function findUserIdByEmail(executor: Executor, email: string): Promise<string | undefined> {
  const row = await executor
    .selectFrom("users")
    .select("id")
    .where("email", "=", email.toLowerCase())
    .executeTakeFirst();

  return row?.id;
}
