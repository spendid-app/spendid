/** Job a runner took from the queue, leased to it until it ends or its lease runs out. */
export type ClaimedJob = {
  readonly id: string;
  readonly type: string;
  /** JSON text given when the job was queued. */
  readonly payload: string;
  /** Runs of the job so far, this one included. */
  readonly attempts: number;
};

/**
 * Runs one job of a type.
 *
 * It must be idempotent: a job whose lease runs out before it ends, after a crash or a run longer than the lease, is
 * taken again and runs once more. It throws to have the job run again later.
 *
 * The signal aborts when the runner stops. A long handler checks it between two steps and throws: the job is then
 * queued again, that run not counted.
 */
type JobHandler = (job: ClaimedJob, signal: AbortSignal) => Promise<void>;

/** How the runner handles the jobs of one type. */
export type JobDefinition = {
  readonly run: JobHandler;
  /**
   * Time between two runs of a recurring type, from the end of one to the start of the next.
   *
   * The runner queues a first run when no run of the type is queued or running, and the next one in the transaction
   * that marks a run done, or failed for good. Undefined for a type queued only by the writes that need it.
   */
  readonly everyMs?: number | undefined;
};

/** Job types the runner takes, with how it handles each; a job of another type stays queued. */
export type JobDefinitions = Readonly<Record<string, JobDefinition>>;
