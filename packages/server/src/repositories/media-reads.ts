import type { Selectable, SelectQueryBuilder } from "kysely";
import type { Database, Executor } from "../db/schema";
import type { Media, StoredMedia } from "../models/media";
import type { IdRange } from "../models/snapshot";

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

/** Columns of a photo that the clients read, its expense taken from the join. */
type LiveMediaRow = {
  readonly id: string;
  readonly expense_id: string;
  readonly mime: Media["mime"];
  readonly size: number;
};

function toLiveMedia(row: LiveMediaRow): Media {
  return {
    id: row.id,
    expenseId: row.expense_id,
    mime: row.mime,
    size: row.size,
  };
}

/** Photos of the live expenses of a group: a deleted expense has none to show. */
function selectLiveMedia(
  executor: Executor,
  groupId: string,
): SelectQueryBuilder<Database, "media" | "expenses", LiveMediaRow> {
  return executor
    .selectFrom("media")
    .innerJoin("expenses", (join) =>
      join.onRef("expenses.id", "=", "media.expense_id").onRef("expenses.group_id", "=", "media.group_id"),
    )
    .select(["media.id", "expenses.id as expense_id", "media.mime", "media.size"])
    .where("media.group_id", "=", groupId)
    .where("expenses.deleted_at", "is", null);
}

/**
 * Reads photos of live expenses of a group by identifier, as the clients read them.
 *
 * @param groupId - Group of the photos.
 * @param mediaIds - Photos to read.
 * @returns The photos, in no order; one that is deleted, or whose expense is, is left out.
 */
export async function findLiveMedia(
  executor: Executor,
  groupId: string,
  mediaIds: readonly string[],
): Promise<Media[]> {
  if (mediaIds.length === 0) {
    return [];
  }

  const rows = await selectLiveMedia(executor, groupId).where("media.id", "in", mediaIds).execute();

  return rows.map(toLiveMedia);
}

/**
 * Reads the photos of the live expenses of a group in the order of their identifiers, after one of them.
 *
 * @param groupId - Group whose photos are read.
 * @param range - Photo after which they start, and how many to read at most.
 * @returns The photos.
 */
export async function listLiveMediaAfter(executor: Executor, groupId: string, range: IdRange): Promise<Media[]> {
  let query = selectLiveMedia(executor, groupId);

  if (range.after !== undefined) {
    query = query.where("media.id", ">", range.after);
  }

  const rows = await query.orderBy("media.id").limit(range.limit).execute();

  return rows.map(toLiveMedia);
}

/**
 * Reads the keys of the files of every photo of a group, image and thumbnail alike.
 *
 * @param groupId - Group about to be deleted for good, whose photo rows go with it.
 */
export async function listGroupMediaKeys(executor: Executor, groupId: string): Promise<string[]> {
  const rows = await executor
    .selectFrom("media")
    .select(["storage_key", "thumb_key"])
    .where("group_id", "=", groupId)
    .execute();

  return rows.flatMap((row) => [row.storage_key, row.thumb_key]);
}
