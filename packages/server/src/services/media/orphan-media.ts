import type { Kysely } from "kysely";
import type { Database } from "../../db/schema";
import { findReferencedFileKeys } from "../../repositories/media-references";
import type { MediaFiles } from "../../storage/media-files";
import { createLogger } from "../../utils/logger";
import { chunksOf, mapInSequence, sum } from "../../utils/sequence";
import { MS_PER_DAY } from "../../utils/time";

const log = createLogger("jobs");

/**
 * Age a stored file reaches before it may be taken for an orphan.
 *
 * An upload writes its files before the transaction that references them, so a file younger than this may belong to
 * an upload still running. It is far longer than any upload takes.
 */
export const ORPHAN_MEDIA_GRACE_MS = MS_PER_DAY;

/** Time a file stays in the quarantine, counted from its move there, before it is erased. */
export const ORPHAN_MEDIA_QUARANTINE_MS = 30 * MS_PER_DAY;

/** Keys that one check of the references reads at most, well below the parameters a query may bind. */
const KEYS_PER_REFERENCE_CHECK = 1000;

/** What the removal of orphan files works on. */
export type OrphanMediaDependencies = {
  readonly db: Kysely<Database>;
  /** Files of the media under `STORAGE_DIR`. */
  readonly files: Pick<
    MediaFiles,
    "listWrittenBefore" | "listQuarantinedBefore" | "quarantine" | "restore" | "removeQuarantined"
  >;
};

/** Numbers of files that one removal of orphan files handled. */
export type OrphanMediaOutcome = {
  /** Referenced files put back from the quarantine. */
  readonly restored: number;
  /** Orphan files erased at the end of their time in the quarantine. */
  readonly erased: number;
  /** Orphan files moved to the quarantine. */
  readonly quarantined: number;
};

/** Keys of one check of the references, split by whether a row references them. */
type CheckedKeys = {
  readonly referenced: readonly string[];
  readonly orphans: readonly string[];
};

/** Checks the references of the keys chunk by chunk, and returns the number of files the handling of them counted. */
async function handleCheckedKeys(
  db: Kysely<Database>,
  keys: readonly string[],
  signal: AbortSignal | undefined,
  handle: (checked: CheckedKeys) => Promise<number>,
): Promise<number> {
  const handled = await mapInSequence(chunksOf(keys, KEYS_PER_REFERENCE_CHECK), async (chunk) => {
    signal?.throwIfAborted();

    const referenced = await findReferencedFileKeys(db, chunk);
    const orphans = chunk.filter((key) => !referenced.has(key));

    log.debug("A chunk of media files is checked against their references.", {
      files: chunk.length,
      orphans: orphans.length,
    });

    return await handle({ referenced: chunk.filter((key) => referenced.has(key)), orphans });
  });

  return sum(handled);
}

/**
 * Moves the orphan files to the quarantine, puts back those referenced again and erases the expired ones.
 *
 * An orphan is a stored file that no row references, older than {@link ORPHAN_MEDIA_GRACE_MS}; it is erased once it
 * stayed {@link ORPHAN_MEDIA_QUARANTINE_MS} in the quarantine.
 *
 * Orphans are left behind by a server that stopped between the commit that removed their rows and the removal of the
 * files. Every file also looks like one on an empty, wrong or older database, so nothing is erased at once. A file a
 * photo, its thumbnail or a profile photo references is never moved nor erased, whatever its age.
 *
 * The files are listed first, then their references are read: a row committed before that read keeps its file, and an
 * upload that commits after it wrote its files after the listing, so they are too young to be listed. A retried upload
 * of the same bytes writes files under new keys, which the same holds for, and answers the photo already stored, whose
 * row keeps its files. Running it again changes nothing more.
 *
 * @param dependencies - Database and media files.
 * @param now - Current time, in milliseconds since the epoch, from which both delays count back.
 * @param signal - Aborted to stop between two checks of the references; what is done stays done.
 * @returns The numbers of files put back, erased and moved.
 * @throws The reason of the signal, once it is aborted.
 */
export async function removeOrphanMedia(
  dependencies: OrphanMediaDependencies,
  now: number,
  signal?: AbortSignal,
): Promise<OrphanMediaOutcome> {
  const { db, files } = dependencies;
  const quarantinedFiles = await files.listQuarantinedBefore(Number.POSITIVE_INFINITY);
  const restored = await handleCheckedKeys(db, quarantinedFiles, signal, async ({ referenced }) =>
    files.restore(referenced),
  );

  if (restored > 0) {
    log.warning(`Referenced media files were put back from the quarantine: ${restored}.`);
  }

  const expiredFiles = await files.listQuarantinedBefore(now - ORPHAN_MEDIA_QUARANTINE_MS);
  const erased = await handleCheckedKeys(db, expiredFiles, signal, async ({ orphans }) =>
    files.removeQuarantined(orphans),
  );
  const oldFiles = await files.listWrittenBefore(now - ORPHAN_MEDIA_GRACE_MS);

  log.debug("The media files past their grace delay are listed.", { files: oldFiles.length });

  const quarantined = await handleCheckedKeys(db, oldFiles, signal, async ({ orphans }) =>
    files.quarantine(orphans, now),
  );

  if (quarantined > 0) {
    log.warning(`Orphan media files were moved to the quarantine: ${quarantined}.`);
  }

  return { restored, erased, quarantined };
}
