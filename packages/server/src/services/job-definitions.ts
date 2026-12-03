import type { Kysely } from "kysely";
import type { Database } from "../db/schema";
import type { GroupLogListener } from "../models/group-log";
import type { JobDefinitions } from "../models/jobs";
import type { MediaFiles } from "../storage/media-files";
import { createLogger } from "../utils/logger";
import { MS_PER_DAY } from "../utils/time";
import type { Clock } from "../utils/time";
import { deleteDueAccounts } from "./account-deletion";
import { deleteEmptyGroups } from "./empty-groups";
import { removeOrphanMedia } from "./orphan-media";
import { purgeExpiredData } from "./purge";

const log = createLogger("jobs");

/** Type of the job that purges the data kept only for a while. */
export const PURGE_JOB_TYPE = "purge";

/** Time between the end of a purge and the start of the next one. */
const PURGE_INTERVAL_MS = MS_PER_DAY;

/** Type of the job that removes the stored files that no row references. */
export const ORPHAN_MEDIA_JOB_TYPE = "orphan-media";

/** Time between the end of a removal of orphan files and the start of the next one. */
const ORPHAN_MEDIA_INTERVAL_MS = MS_PER_DAY;

/** Type of the job that deletes the accounts whose deletion is due. */
export const ACCOUNT_DELETION_JOB_TYPE = "account-deletion";

/** Time between the end of a deletion of accounts and the start of the next one. */
const ACCOUNT_DELETION_INTERVAL_MS = MS_PER_DAY;

/** Type of the job that deletes the groups left without a member account for too long. */
export const EMPTY_GROUPS_JOB_TYPE = "empty-groups";

/** Time between the end of a deletion of empty groups and the start of the next one. */
const EMPTY_GROUPS_INTERVAL_MS = MS_PER_DAY;

/** What the jobs of the server work on. */
export type JobDependencies = {
  readonly db: Kysely<Database>;
  /** Files of the media under `STORAGE_DIR`. */
  readonly files: MediaFiles;
  /** `Date.now` on the server. */
  readonly now: Clock;
  /** Told after the commit of each write of a job to the log of a group; nothing by default. */
  readonly onGroupLogAdvanced?: GroupLogListener | undefined;
};

/** Listener of the group logs of jobs that nobody listens to. */
function ignoreLogAdvance(): void {
  // Without a listener, members learn of the writes of the jobs at their next synchronization.
}

/**
 * Lists the job types of the server, with how the runner handles each.
 *
 * @param dependencies - Database, media files, clock and listener of the group logs of the jobs.
 * @returns The definitions, by type.
 */
export function serverJobDefinitions(dependencies: JobDependencies): JobDefinitions {
  const { now } = dependencies;
  const onGroupLogAdvanced = dependencies.onGroupLogAdvanced ?? ignoreLogAdvance;

  return {
    [PURGE_JOB_TYPE]: {
      run: async function runPurge(_job, signal): Promise<void> {
        log.info("The purge removed the data past its retention delay.", {
          ...(await purgeExpiredData(dependencies, now(), signal)),
        });
      },
      everyMs: PURGE_INTERVAL_MS,
    },
    [ORPHAN_MEDIA_JOB_TYPE]: {
      run: async function runOrphanMediaRemoval(_job, signal): Promise<void> {
        log.info("The removal of orphan media files ended.", {
          removedFiles: await removeOrphanMedia(dependencies, now(), signal),
        });
      },
      everyMs: ORPHAN_MEDIA_INTERVAL_MS,
    },
    [ACCOUNT_DELETION_JOB_TYPE]: {
      run: async function runAccountDeletion(_job, signal): Promise<void> {
        const accounts = await deleteDueAccounts(
          {
            ...dependencies,
            onGroupLogAdvanced,
          },
          now(),
          signal,
        );

        log.info("The deletion of the accounts past their delay ended.", { accounts });
      },
      everyMs: ACCOUNT_DELETION_INTERVAL_MS,
    },
    [EMPTY_GROUPS_JOB_TYPE]: {
      run: async function runEmptyGroupsDeletion(_job, signal): Promise<void> {
        log.info("The deletion of the groups left empty past their delay ended.", {
          groups: await deleteEmptyGroups(dependencies, now(), signal),
        });
      },
      everyMs: EMPTY_GROUPS_INTERVAL_MS,
    },
  };
}
