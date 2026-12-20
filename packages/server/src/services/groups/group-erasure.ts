import type { Kysely, Transaction } from "kysely";
import type { Database } from "../../db/schema";
import { writeTransaction } from "../../db/transaction";
import { lockGroupIfPresent } from "../../repositories/change-log";
import { listGroupMediaKeys } from "../../repositories/media-reads";
import type { MediaFiles } from "../../storage/media-files";
import { createLogger } from "../../utils/logger";

const log = createLogger("jobs");

/** What the erasure of a group works on. */
export type GroupErasureDependencies = {
  readonly db: Kysely<Database>;
  /** Files of the media, whose photos go with their group. */
  readonly files: Pick<MediaFiles, "remove">;
};

/** Why and when one group is erased. */
export type GroupErasure = {
  /** Deletes the locked group if it is still eligible, and tells whether it did. */
  readonly eraseIfEligible: (trx: Transaction<Database>) => Promise<boolean>;
  /** Sentence logged when the group stays. */
  readonly keptMessage: string;
  /** Sentence logged once the group is erased. */
  readonly erasedMessage: string;
};

/**
 * Erases one group with everything it holds, if it is still eligible under its lock, then the files of its photos.
 *
 * The keys are read under the lock, so they are those of the rows that the deletion takes. The files go once the
 * transaction is committed, so no row ever points to a missing file.
 *
 * @returns Whether the group was erased; `false` when it is gone or no longer eligible.
 */
export async function eraseGroupIfEligible(
  dependencies: GroupErasureDependencies,
  groupId: string,
  erasure: GroupErasure,
): Promise<boolean> {
  const fileKeys = await writeTransaction(dependencies.db, async (trx): Promise<string[] | undefined> => {
    if (!(await lockGroupIfPresent(trx, groupId))) {
      return undefined;
    }

    const keys = await listGroupMediaKeys(trx, groupId);

    return (await erasure.eraseIfEligible(trx)) ? keys : undefined;
  });

  if (fileKeys === undefined) {
    log.debug(erasure.keptMessage, { groupId });

    return false;
  }

  log.debug(erasure.erasedMessage, { groupId, files: fileKeys.length });
  await dependencies.files.remove(fileKeys);

  return true;
}
