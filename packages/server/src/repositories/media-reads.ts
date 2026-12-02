import type { Selectable } from "kysely";
import type { Database, Executor } from "../db/schema";
import type { StoredMedia } from "../models/media";

type MediaRow = Pick<
  Selectable<Database["media"]>,
  "id" | "expense_id" | "mime" | "size" | "storage_key" | "thumb_key"
>;

const MEDIA_COLUMNS = ["id", "expense_id", "mime", "size", "storage_key", "thumb_key"] as const;

function toStoredMedia(row: MediaRow, expenseId: string): StoredMedia {
  return {
    id: row.id,
    expenseId: row.expense_id ?? expenseId,
    mime: row.mime,
    size: row.size,
    storageKey: row.storage_key,
    thumbnailKey: row.thumb_key,
  };
}

/**
 * Lists the photos of an expense, oldest first.
 *
 * @param expenseId - Expense of the group.
 * @returns The photos with the keys of their files; none for an unknown expense.
 */
export async function listExpenseMedia(executor: Executor, groupId: string, expenseId: string): Promise<StoredMedia[]> {
  const rows = await executor
    .selectFrom("media")
    .select(MEDIA_COLUMNS)
    .where("group_id", "=", groupId)
    .where("expense_id", "=", expenseId)
    .orderBy("created_at")
    .orderBy("id")
    .execute();

  return rows.map((row) => toStoredMedia(row, expenseId));
}

/**
 * Reads one photo of an expense.
 *
 * @param mediaId - Photo to read.
 * @returns The photo with the keys of its files, or `undefined` when the expense of the group has no such photo.
 */
export async function readExpenseMedia(
  executor: Executor,
  groupId: string,
  expenseId: string,
  mediaId: string,
): Promise<StoredMedia | undefined> {
  const row = await executor
    .selectFrom("media")
    .select(MEDIA_COLUMNS)
    .where("group_id", "=", groupId)
    .where("expense_id", "=", expenseId)
    .where("id", "=", mediaId)
    .executeTakeFirst();

  return row === undefined ? undefined : toStoredMedia(row, expenseId);
}

/**
 * Finds the photo of an expense that was stored from an upload with the given digest.
 *
 * @param uploadDigest - SHA-256 of the bytes of the upload, before re-encoding.
 * @returns The photo, or `undefined` when no photo of the expense comes from those bytes.
 */
export async function findExpenseMediaByDigest(
  executor: Executor,
  groupId: string,
  expenseId: string,
  uploadDigest: Uint8Array,
): Promise<StoredMedia | undefined> {
  const row = await executor
    .selectFrom("media")
    .select(MEDIA_COLUMNS)
    .where("group_id", "=", groupId)
    .where("expense_id", "=", expenseId)
    .where("sha256", "=", uploadDigest)
    .executeTakeFirst();

  return row === undefined ? undefined : toStoredMedia(row, expenseId);
}
