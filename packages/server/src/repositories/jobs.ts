import type { Transaction } from "kysely";
import type { SkipLockedRows } from "../db/dialect/row-locks";
import type { Database, Executor } from "../db/schema";
import type { ClaimedJob } from "../models/jobs";

/** Job to queue. */
export type NewJob = {
  readonly id: string;
  readonly type: string;
  /** JSON text for the handler. */
  readonly payload: string;
  /** Earliest time the job may run, in milliseconds since the epoch. */
  readonly runAt: number;
  readonly createdAt: number;
};

/** Which job a runner may take, and until when it keeps it. */
export type JobClaim = {
  /** Types the runner knows how to run; a job of another type stays queued. */
  readonly types: readonly string[];
  /** Current time, in milliseconds since the epoch: a queued job is due from its `run_at` on. */
  readonly now: number;
  /** End of the lease of the job taken; a running job whose lease has ended is taken again. */
  readonly lockedUntil: number;
};

/**
 * Queues a job.
 *
 * @param job - Job to queue, with the time from which it may run.
 */
export async function insertJob(executor: Executor, job: NewJob): Promise<void> {
  await executor
    .insertInto("jobs")
    .values({
      id: job.id,
      type: job.type,
      payload: job.payload,
      run_at: job.runAt,
      created_at: job.createdAt,
    })
    .execute();
}

/**
 * Tells whether a job of a type is queued or running.
 *
 * @param type - Type of job to look for.
 */
export async function hasPendingJob(executor: Executor, type: string): Promise<boolean> {
  const row = await executor
    .selectFrom("jobs")
    .select("id")
    .where("type", "=", type)
    .where("state", "in", ["queued", "running"])
    .executeTakeFirst();

  return row !== undefined;
}

/**
 * Takes the job that has waited the longest among the due ones, and leases it to the caller.
 *
 * A job is due when it is queued and its time has come, or running with a lease that has ended, whatever its runs
 * so far: the caller gives up one that has none left. The job read is
 * locked until the transaction ends, and another transaction skips it, so that two runners never take the same job.
 *
 * @param trx - Write transaction of the claim, short, which commits before the job runs.
 * @param skipLocked - How the engine locks the job read and skips those another transaction holds.
 * @param claim - Types the runner knows, the current time and the end of the lease.
 * @returns The job, its runs counting this one, or `undefined` when no job is due.
 */
export async function claimDueJob(
  trx: Transaction<Database>,
  skipLocked: SkipLockedRows,
  claim: JobClaim,
): Promise<ClaimedJob | undefined> {
  if (claim.types.length === 0) {
    return undefined;
  }

  const job = await skipLocked(
    trx
      .selectFrom("jobs")
      .select(["id", "type", "payload", "attempts"])
      .where("type", "in", claim.types)
      .where((eb) =>
        eb.or([
          eb.and([eb("state", "=", "queued"), eb("run_at", "<=", claim.now)]),
          eb.and([eb("state", "=", "running"), eb("locked_until", "<=", claim.now)]),
        ]),
      )
      .orderBy("run_at")
      .orderBy("id")
      .limit(1),
  ).executeTakeFirst();

  if (job === undefined) {
    return undefined;
  }

  const attempts = job.attempts + 1;

  await trx
    .updateTable("jobs")
    .set({
      state: "running",
      attempts,
      locked_until: claim.lockedUntil,
    })
    .where("id", "=", job.id)
    .execute();

  return {
    ...job,
    attempts,
  };
}

/**
 * Marks a job done, so that no runner takes it again.
 *
 * @param jobId - Job that ran to its end.
 */
export async function markJobDone(executor: Executor, jobId: string): Promise<void> {
  await executor
    .updateTable("jobs")
    .set({
      state: "done",
      locked_until: null,
    })
    .where("id", "=", jobId)
    .execute();
}

/**
 * Queues a job that failed again, to run once its delay is over.
 *
 * @param jobId - Job that failed.
 * @param runAt - Time of its next run, in milliseconds since the epoch.
 * @param error - Message of its error, kept for the person running the instance.
 */
export async function requeueJob(executor: Executor, jobId: string, runAt: number, error: string): Promise<void> {
  await executor
    .updateTable("jobs")
    .set({
      state: "queued",
      run_at: runAt,
      locked_until: null,
      last_error: error,
    })
    .where("id", "=", jobId)
    .execute();
}

/**
 * Queues again a job whose run was interrupted, due as it was, with the runs it had before that one.
 *
 * @param jobId - Job that was interrupted.
 * @param attempts - Runs of the job without the interrupted one.
 */
export async function releaseJob(executor: Executor, jobId: string, attempts: number): Promise<void> {
  await executor
    .updateTable("jobs")
    .set({
      state: "queued",
      attempts,
      locked_until: null,
    })
    .where("id", "=", jobId)
    .execute();
}

/**
 * Marks a job failed for good, after its last run failed.
 *
 * @param jobId - Job that failed.
 * @param error - Message of its last error.
 * @param attempts - Runs the job had.
 */
export async function markJobFailed(executor: Executor, jobId: string, error: string, attempts: number): Promise<void> {
  await executor
    .updateTable("jobs")
    .set({
      state: "failed",
      attempts,
      locked_until: null,
      last_error: error,
    })
    .where("id", "=", jobId)
    .execute();
}

/**
 * Counts the queued jobs whose time has come, which wait for a runner.
 *
 * @param now - Current time, in milliseconds since the epoch.
 */
export async function countDueJobs(executor: Executor, now: number): Promise<number> {
  const row = await executor
    .selectFrom("jobs")
    .select(({ fn }) => fn.countAll<number>().as("count"))
    .where("state", "=", "queued")
    .where("run_at", "<=", now)
    .executeTakeFirstOrThrow();

  return row.count;
}
