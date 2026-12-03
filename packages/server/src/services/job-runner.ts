import type { Kysely, Transaction } from "kysely";
import type { OpenDatabase } from "../db/database";
import { SKIP_LOCKED_ROWS } from "../db/dialect/row-locks";
import type { SkipLockedRows } from "../db/dialect/row-locks";
import type { Database } from "../db/schema";
import { writeTransaction } from "../db/transaction";
import type { ClaimedJob, JobDefinition, JobDefinitions } from "../models/jobs";
import {
  claimDueJob,
  hasPendingJob,
  insertJob,
  markJobDone,
  markJobFailed,
  releaseJob,
  requeueJob,
} from "../repositories/jobs";
import type { NewJob } from "../repositories/jobs";
import { createLogger } from "../utils/logger";
import { mapInSequence } from "../utils/sequence";
import { MS_PER_HOUR, MS_PER_MINUTE } from "../utils/time";
import type { Clock } from "../utils/time";

const log = createLogger("jobs");

/** Payload of a job queued without one, such as the run of a recurring type. */
const EMPTY_PAYLOAD = "{}";

/** Error kept for a job whose last allowed run never ended, such as one that killed its process. */
const LEASE_RAN_OUT = "The lease of the last run ran out before it ended.";

/** Pace of a job runner: how often it looks for jobs, how long it keeps one, and how it retries a failed one. */
export type JobRunnerSettings = {
  /** Time between two looks for due jobs. */
  readonly pollIntervalMs: number;
  /** Time a running job stays leased to its runner; past it, a runner takes the job again. */
  readonly leaseMs: number;
  /** Runs of a job, the first one included, before it stays failed. */
  readonly maxAttempts: number;
  /** Delay before the second run of a failed job, doubled before each run after it. */
  readonly retryBaseMs: number;
  /** Longest delay before the next run of a failed job. */
  readonly retryMaxMs: number;
};

/** Pace of the job runner of the server. */
const DEFAULT_JOB_RUNNER_SETTINGS: JobRunnerSettings = {
  pollIntervalMs: MS_PER_MINUTE,
  leaseMs: 15 * MS_PER_MINUTE,
  maxAttempts: 5,
  retryBaseMs: MS_PER_MINUTE,
  retryMaxMs: MS_PER_HOUR,
};

/** What a job runner works on. */
export type JobRunnerOptions = {
  /** Database of the queue, whose engine decides how a job is taken. */
  readonly database: OpenDatabase<Database>;
  readonly definitions: JobDefinitions;
  /** {@link DEFAULT_JOB_RUNNER_SETTINGS} by default. */
  readonly settings?: JobRunnerSettings | undefined;
  /** `Date.now` by default. */
  readonly now?: Clock | undefined;
};

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Runs the jobs of the `jobs` queue, one at a time, in the order of their time.
 *
 * Each job is taken in a short transaction that leases it, runs outside of any transaction, then is marked done, or
 * queued again after a delay that doubles with each failed run, until it fails for good. A recurring type then waits
 * for its next scheduled run, as after a success. Several runners may share the queue: a job is leased to one of them
 * at a time, and taken again once its lease has ended, unless it has had all its runs: it then fails for good, so
 * that a job that kills its process does not run forever.
 */
export class JobRunner {
  readonly #db: Kysely<Database>;
  readonly #skipLocked: SkipLockedRows;
  readonly #definitions: JobDefinitions;
  readonly #settings: JobRunnerSettings;
  readonly #now: Clock;
  #timer: ReturnType<typeof setInterval> | undefined;
  #polling: Promise<void> = Promise.resolve();
  #busy = false;
  /** Aborted once the runner stops, which tells the job that runs to end. */
  readonly #stop = new AbortController();

  /** @param options - Database, job types and pace of the runner. */
  constructor(options: JobRunnerOptions) {
    this.#db = options.database.db;
    this.#skipLocked = SKIP_LOCKED_ROWS[options.database.kind];
    this.#definitions = options.definitions;
    this.#settings = options.settings ?? DEFAULT_JOB_RUNNER_SETTINGS;
    this.#now = options.now ?? Date.now;
  }

  /** Polls the queue at once, then at each poll interval, until {@link JobRunner.stop}; an error is logged. */
  start(): void {
    this.#timer = setInterval(() => {
      this.#pollInBackground();
    }, this.#settings.pollIntervalMs);
    this.#pollInBackground();
  }

  /**
   * Queues a run of each recurring type that has none queued or running, then runs every due job, one after another.
   *
   * @returns The number of jobs taken, those that failed or were given up included.
   */
  async poll(): Promise<number> {
    await this.#queueRecurringJobs();

    return await this.#runDueJobs();
  }

  /** Stops polling, tells the job that runs to end and resolves once it has; no job starts after that. */
  async stop(): Promise<void> {
    this.#stop.abort();
    clearInterval(this.#timer);
    await this.#polling;
  }

  #pollInBackground(): void {
    if (this.#busy || this.#stop.signal.aborted) {
      return;
    }

    this.#busy = true;
    this.#polling = this.#pollAndLog();
  }

  async #pollAndLog(): Promise<void> {
    try {
      await this.poll();
    } catch (error) {
      log.error("The job runner could not take or settle a job.", error);
    } finally {
      this.#busy = false;
    }
  }

  #newJob(type: string, runAt: number): NewJob {
    return {
      id: crypto.randomUUID(),
      type,
      payload: EMPTY_PAYLOAD,
      runAt,
      createdAt: this.#now(),
    };
  }

  async #queueRecurringJobs(): Promise<void> {
    const recurringTypes = Object.entries(this.#definitions)
      .filter(([, definition]) => definition.everyMs !== undefined)
      .map(([type]) => type);

    await mapInSequence(recurringTypes, async (type) => {
      await writeTransaction(this.#db, async (trx) => {
        if (!(await hasPendingJob(trx, type))) {
          await insertJob(trx, this.#newJob(type, this.#now()));
          log.debug("A recurring job is queued, since none of its type is pending.", { type });
        }
      });
    });
  }

  async #runDueJobs(): Promise<number> {
    if (this.#stop.signal.aborted) {
      return 0;
    }

    const job = await this.#claim();

    if (job === undefined) {
      return 0;
    }

    log.debug("A due job is claimed.", {
      jobId: job.id,
      type: job.type,
      attempts: job.attempts,
    });
    await this.#run(job);

    return 1 + (await this.#runDueJobs());
  }

  async #claim(): Promise<ClaimedJob | undefined> {
    const now = this.#now();

    return await writeTransaction(this.#db, (trx) =>
      claimDueJob(trx, this.#skipLocked, {
        types: Object.keys(this.#definitions),
        now,
        lockedUntil: now + this.#settings.leaseMs,
      }),
    );
  }

  async #run(job: ClaimedJob): Promise<void> {
    const definition = this.#definitions[job.type];

    if (definition === undefined) {
      throw new Error(`The job ${job.id} has the type ${job.type}, which the runner does not know.`);
    }

    // The claim counted a run more than allowed: the last one ran out of its lease without being settled.
    if (job.attempts > this.#settings.maxAttempts) {
      await this.#giveUp(job, definition, new Error(LEASE_RAN_OUT));

      return;
    }

    try {
      await definition.run(job, this.#stop.signal);
    } catch (error) {
      await (this.#stop.signal.aborted ? this.#settleInterruption(job) : this.#settleFailure(job, definition, error));

      return;
    }

    await this.#settleSuccess(job, definition);
  }

  /** Queues the next run of a recurring type, in the transaction that ends a run; nothing for another type. */
  async #queueNextRun(trx: Transaction<Database>, type: string, definition: JobDefinition): Promise<void> {
    const { everyMs } = definition;

    if (everyMs !== undefined) {
      await insertJob(trx, this.#newJob(type, this.#now() + everyMs));
    }
  }

  async #settleSuccess(job: ClaimedJob, definition: JobDefinition): Promise<void> {
    await writeTransaction(this.#db, async (trx) => {
      await markJobDone(trx, job.id);
      await this.#queueNextRun(trx, job.type, definition);
    });
    log.debug("A job ran to its end.", {
      jobId: job.id,
      type: job.type,
      attempts: job.attempts,
    });
  }

  /** Marks a job failed for good once it has had its runs, and queues the next run of a recurring type. */
  async #giveUp(job: ClaimedJob, definition: JobDefinition, error: unknown): Promise<void> {
    const runs = Math.min(job.attempts, this.#settings.maxAttempts);

    await writeTransaction(this.#db, async (trx) => {
      await markJobFailed(trx, job.id, errorMessage(error), runs);
      await this.#queueNextRun(trx, job.type, definition);
    });
    log.error(`The job ${job.id} of type ${job.type} failed for the last time, after ${runs} runs.`, error);
  }

  /** Queues again a job that ended because the runner stops, without counting the run against its attempts. */
  async #settleInterruption(job: ClaimedJob): Promise<void> {
    await releaseJob(this.#db, job.id, job.attempts - 1);
    log.debug("A job was interrupted by the stop of the runner; it runs again later.", {
      jobId: job.id,
      type: job.type,
    });
  }

  async #settleFailure(job: ClaimedJob, definition: JobDefinition, error: unknown): Promise<void> {
    if (job.attempts >= this.#settings.maxAttempts) {
      await this.#giveUp(job, definition, error);

      return;
    }

    await requeueJob(this.#db, job.id, this.#now() + this.#retryDelay(job.attempts), errorMessage(error));
    log.warning(`The job ${job.id} of type ${job.type} failed at run ${job.attempts}; it runs again later.`);
  }

  /** Delay before the next run of a job that failed at a run: the base delay, doubled at each run, capped. */
  #retryDelay(attempts: number): number {
    return Math.min(this.#settings.retryBaseMs * 2 ** (attempts - 1), this.#settings.retryMaxMs);
  }
}
