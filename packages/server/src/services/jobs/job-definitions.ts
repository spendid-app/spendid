import type { Kysely } from "kysely";
import type { Database } from "../../db/schema";
import type { GroupLogListener } from "../../models/group-log";
import type { JobDefinitions } from "../../models/jobs";
import type { MediaFiles } from "../../storage/media-files";
import { createLogger } from "../../utils/logger";
import { MS_PER_DAY } from "../../utils/time";
import type { Clock } from "../../utils/time";
import { deleteDueAccounts } from "../accounts/account-deletion";
import { deleteEmptyGroups } from "./empty-groups";
import { ignoreLogAdvance } from "../groups/log-entries";
import { removeOrphanMedia } from "../media/orphan-media";
import { purgeExpiredData } from "./purge";

const log = createLogger("jobs");

export const PURGE_JOB_TYPE = "purge";

const PURGE_INTERVAL_MS = MS_PER_DAY;

export const ORPHAN_MEDIA_JOB_TYPE = "orphan-media";

const ORPHAN_MEDIA_INTERVAL_MS = MS_PER_DAY;

export const ACCOUNT_DELETION_JOB_TYPE = "account-deletion";

const ACCOUNT_DELETION_INTERVAL_MS = MS_PER_DAY;

export const EMPTY_GROUPS_JOB_TYPE = "empty-groups";

const EMPTY_GROUPS_INTERVAL_MS = MS_PER_DAY;

/** What the jobs of the server work on. */
export type JobDependencies = {
  readonly db: Kysely<Database>;
  readonly files: MediaFiles;
  readonly now: Clock;
  /** Told after the commit of each write of a job to the log of a group; nothing by default. */
  readonly onGroupLogAdvanced?: GroupLogListener | undefined;
};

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
          ...(await removeOrphanMedia(dependencies, now(), signal)),
        });
      },
      everyMs: ORPHAN_MEDIA_INTERVAL_MS,
    },
    [ACCOUNT_DELETION_JOB_TYPE]: {
      run: async function runAccountDeletion(_job, signal): Promise<void> {
        const accounts = await deleteDueAccounts({ ...dependencies, onGroupLogAdvanced }, now(), signal);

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
