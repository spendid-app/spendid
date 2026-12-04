import type { Kysely } from "kysely";
import type { Database } from "../db/schema";
import { countDueJobs } from "../repositories/jobs";
import { formatMetrics, gauge } from "../utils/prometheus";
import type { RequestMetrics } from "../utils/request-metrics";
import type { Clock } from "../utils/time";
import type { UserStreams } from "../utils/user-streams";

/** What the metrics read. */
export type MetricsDependencies = {
  readonly db: Kysely<Database>;
  /** Requests counted since the server started. */
  readonly requests: RequestMetrics;
  /** Event streams open at the time of the scrape. */
  readonly userStreams: UserStreams;
  readonly now: Clock;
};

/**
 * Reads the metrics of the server, in the Prometheus text format.
 *
 * They hold counts and durations only: route patterns, methods and statuses as labels, never a path, an identifier or
 * a text a user sent.
 *
 * @param dependencies - Request counters, event streams and database of the job queue.
 * @returns The text of the metrics.
 */
export async function readMetrics(dependencies: MetricsDependencies): Promise<string> {
  const dueJobs = await countDueJobs(dependencies.db, dependencies.now());

  return formatMetrics([
    ...dependencies.requests.families(),
    gauge("spendid_sse_connections", "Event streams open.", dependencies.userStreams.count()),
    gauge("spendid_jobs_due", "Queued background jobs whose time has come, waiting for the runner.", dueJobs),
  ]);
}
