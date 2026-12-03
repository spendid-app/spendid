import type { Kysely } from "kysely";
import type { Database } from "../db/schema";
import { findReferencedFileKeys } from "../repositories/media-references";
import type { MediaFiles } from "../storage/media-files";
import { createLogger } from "../utils/logger";
import { chunksOf, mapInSequence } from "../utils/sequence";
import { MS_PER_DAY } from "../utils/time";

const log = createLogger("jobs");

/**
 * Age a stored file reaches before it may be removed as an orphan.
 *
 * An upload writes its files before the transaction that references them, so a file younger than this may belong to
 * an upload still running. It is far longer than any upload takes.
 */
export const ORPHAN_MEDIA_GRACE_MS = MS_PER_DAY;

/** Keys that one check of the references reads at most, well below the parameters a query may bind. */
const KEYS_PER_REFERENCE_CHECK = 1000;

/** What the removal of orphan files works on. */
export type OrphanMediaDependencies = {
  readonly db: Kysely<Database>;
  /** Files of the media under `STORAGE_DIR`. */
  readonly files: Pick<MediaFiles, "listWrittenBefore" | "remove">;
};

/**
 * Removes the stored files that no row references, once they are older than {@link ORPHAN_MEDIA_GRACE_MS}.
 *
 * They are left behind by a server that stopped between the commit that removed their rows and the removal of the
 * files. A file a photo, its thumbnail or a profile photo references is never removed, whatever its age.
 *
 * The files are listed first, then their references are read: a row committed before that read keeps its file, and an
 * upload that commits after it wrote its files after the listing, so they are too young to be listed. A retried upload
 * of the same bytes writes files under new keys, which the same holds for, and answers the photo already stored, whose
 * row keeps its files. Running it again removes nothing more.
 *
 * @param dependencies - Database and media files.
 * @param now - Current time, in milliseconds since the epoch, from which the grace period counts back.
 * @param signal - Aborted to stop between two checks of the references; what is removed stays removed.
 * @returns The number of orphan files found, each removed unless the store logged that it could not be.
 * @throws The reason of the signal, once it is aborted.
 */
export async function removeOrphanMedia(
  dependencies: OrphanMediaDependencies,
  now: number,
  signal?: AbortSignal,
): Promise<number> {
  const { db, files } = dependencies;
  const candidates = await files.listWrittenBefore(now - ORPHAN_MEDIA_GRACE_MS);

  log.debug("The media files past their grace delay are listed.", { files: candidates.length });
  const removed = await mapInSequence(chunksOf(candidates, KEYS_PER_REFERENCE_CHECK), async (keys) => {
    signal?.throwIfAborted();

    const referenced = await findReferencedFileKeys(db, keys);
    const orphans = keys.filter((key) => !referenced.has(key));

    log.debug("A chunk of media files is checked against their references.", {
      files: keys.length,
      orphans: orphans.length,
    });

    await files.remove(orphans);

    return orphans.length;
  });

  return removed.reduce((total, count) => total + count, 0);
}
