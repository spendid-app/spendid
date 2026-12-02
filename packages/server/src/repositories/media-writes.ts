import type { Executor } from "../db/schema";
import type { StoredMedia } from "../models/media";

/** Photo to insert, with the digest of its upload and its time of creation. */
export type MediaInsert = StoredMedia & {
  readonly groupId: string;
  /** SHA-256 of the bytes of the upload, before re-encoding. */
  readonly uploadDigest: Uint8Array;
  /** Milliseconds since the epoch. */
  readonly createdAt: number;
};

/**
 * Inserts a photo of an expense.
 *
 * @param media - Photo whose files are already written.
 */
export async function insertMedia(executor: Executor, media: MediaInsert): Promise<void> {
  await executor
    .insertInto("media")
    .values({
      id: media.id,
      group_id: media.groupId,
      expense_id: media.expenseId,
      mime: media.mime,
      size: media.size,
      sha256: media.uploadDigest,
      storage_key: media.storageKey,
      thumb_key: media.thumbnailKey,
      created_at: media.createdAt,
    })
    .execute();
}

/**
 * Deletes one photo of an expense.
 *
 * @param mediaId - Photo to delete.
 */
export async function deleteMedia(
  executor: Executor,
  groupId: string,
  expenseId: string,
  mediaId: string,
): Promise<void> {
  await executor
    .deleteFrom("media")
    .where("group_id", "=", groupId)
    .where("expense_id", "=", expenseId)
    .where("id", "=", mediaId)
    .execute();
}

/**
 * Deletes every photo of the given expenses, for the purge of their tombstones.
 *
 * The rows of a photo do not cascade from its expense: the caller deletes the files of the keys it gets back once its
 * transaction is committed.
 *
 * @param expenseIds - Expenses of the group whose photos go.
 * @returns The keys of the files of the deleted photos, image and thumbnail alike.
 */
export async function deleteMediaOfExpenses(
  executor: Executor,
  groupId: string,
  expenseIds: readonly string[],
): Promise<string[]> {
  if (expenseIds.length === 0) {
    return [];
  }

  const rows = await executor
    .deleteFrom("media")
    .where("group_id", "=", groupId)
    .where("expense_id", "in", expenseIds)
    .returning(["storage_key", "thumb_key"])
    .execute();

  return rows.flatMap((row) => [row.storage_key, row.thumb_key]);
}
