import type { Executor } from "../db/schema";
import { listIfPresent } from "../utils/sequence";

/**
 * Finds which of some file keys a row references: the image or thumbnail of a photo, or the profile photo of an account.
 *
 * @param keys - Keys of stored files.
 * @returns The keys among them that a row references.
 */
export async function findReferencedFileKeys(executor: Executor, keys: readonly string[]): Promise<Set<string>> {
  if (keys.length === 0) {
    return new Set();
  }

  const media = await executor
    .selectFrom("media")
    .select(["storage_key", "thumb_key"])
    .where((where) => where.or([where("storage_key", "in", keys), where("thumb_key", "in", keys)]))
    .execute();
  const avatars = await executor.selectFrom("users").select("avatar_key").where("avatar_key", "in", keys).execute();

  return new Set([
    ...media.flatMap((row) => [row.storage_key, row.thumb_key]),
    ...avatars.flatMap((row) => listIfPresent(row.avatar_key)),
  ]);
}
