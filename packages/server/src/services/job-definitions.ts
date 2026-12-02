import type { Kysely } from "kysely";
import type { Database } from "../db/schema";
import type { JobDefinitions } from "../models/jobs";
import { createLogger } from "../utils/logger";
import { MS_PER_DAY } from "../utils/time";
import type { Clock } from "../utils/time";
import { purgeExpiredData } from "./purge";

const log = createLogger("jobs");

/** Type of the job that purges the data kept only for a while. */
export const PURGE_JOB_TYPE = "purge";

/** Time between the end of a purge and the start of the next one. */
const PURGE_INTERVAL_MS = MS_PER_DAY;

/** What the jobs of the server work on. */
export type JobDependencies = {
  readonly db: Kysely<Database>;
  /** `Date.now` on the server. */
  readonly now: Clock;
};

/**
 * Lists the job types of the server, with how the runner handles each.
 *
 * @param dependencies - Database and clock of the jobs.
 * @returns The definitions, by type.
 */
export function serverJobDefinitions(dependencies: JobDependencies): JobDefinitions {
  const { db, now } = dependencies;

  return {
    [PURGE_JOB_TYPE]: {
      run: async function runPurge(): Promise<void> {
        log.info("The purge removed the data past its retention delay.", { ...(await purgeExpiredData(db, now())) });
      },
      everyMs: PURGE_INTERVAL_MS,
    },
  };
}
