import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import type { Selectable } from "kysely";
import { migrateToLatest } from "../src/db/migrator";
import type { Database } from "../src/db/schema";
import type { ClaimedJob, JobDefinitions } from "../src/models/jobs";
import { insertJob } from "../src/repositories/jobs";
import { JobRunner } from "../src/services/job-runner";
import type { JobRunnerSettings } from "../src/services/job-runner";
import { mapInSequence } from "../src/utils/sequence";
import { MS_PER_MINUTE } from "../src/utils/time";
import { DATABASE_KINDS, openEmptyDatabase } from "./db/databases";
import type { TestDatabase } from "./db/databases";
import { FIXTURE_NOW } from "./group-rows";
import { fixedIdSequence } from "./ids";
import { captureLogs, stopCapturingLogs } from "./logs";

/** Pace of the runners of the tests: the delays of a failed job are 1, 2, then 3 seconds, capped. */
const TEST_SETTINGS: JobRunnerSettings = {
  pollIntervalMs: 10,
  leaseMs: MS_PER_MINUTE,
  maxAttempts: 4,
  retryBaseMs: 1000,
  retryMaxMs: 3000,
};

/** Job type the runners of the tests know. */
const WORK = "work";

/** Jobs that several runners share in the test of the claims. */
const SHARED_JOB_COUNT = 20;

/** Runners that take the shared jobs at the same time. */
const RUNNER_COUNT = 4;

/** Time a job of the test of the claims runs, so that the other runners take jobs meanwhile. */
const WORK_MS = 5;

/** Time the test of the stop waits, to see that the stop does not resolve while a job runs. */
const STOP_WAIT_MS = 50;

const nextId = fixedIdSequence();

type JobRow = Selectable<Database["jobs"]>;

class WorkError extends Error {}

describe.each(DATABASE_KINDS)("job runner on %s", (kind) => {
  let database: TestDatabase;
  let now = FIXTURE_NOW;

  function runner(definitions: JobDefinitions): JobRunner {
    return new JobRunner({
      database,
      definitions,
      settings: TEST_SETTINGS,
      now: () => now,
    });
  }

  async function queue(type = WORK, runAt = now): Promise<string> {
    const id = nextId();

    await insertJob(database.db, {
      id,
      type,
      payload: "{}",
      runAt,
      createdAt: now,
    });

    return id;
  }

  async function readJobs(): Promise<JobRow[]> {
    return await database.db.selectFrom("jobs").selectAll().orderBy("run_at").orderBy("id").execute();
  }

  async function readJob(id: string): Promise<JobRow> {
    return await database.db.selectFrom("jobs").selectAll().where("id", "=", id).executeTakeFirstOrThrow();
  }

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
  });

  beforeEach(async () => {
    now = FIXTURE_NOW;
    await database.db.deleteFrom("jobs").execute();
  });

  afterAll(async () => {
    await database.destroy();
  });

  test("runs a due job once with its payload, and marks it done", async () => {
    const runs: ClaimedJob[] = [];
    const jobId = await queue();
    const jobs = runner({
      [WORK]: {
        run: async (job) => {
          runs.push(job);
        },
      },
    });

    expect(await jobs.poll()).toBe(1);
    expect(await jobs.poll()).toBe(0);
    expect(runs).toEqual([
      {
        id: jobId,
        type: WORK,
        payload: "{}",
        attempts: 1,
      },
    ]);
    expect(await readJob(jobId)).toMatchObject({
      state: "done",
      attempts: 1,
      locked_until: null,
    });
  });

  test("leaves a job queued until its time, and a job of a type it does not know", async () => {
    const later = await queue(WORK, now + 1);
    const other = await queue("other");
    const jobs = runner({ [WORK]: { run: async () => {} } });

    expect(await jobs.poll()).toBe(0);

    now += 1;

    expect(await jobs.poll()).toBe(1);
    expect([(await readJob(later)).state, (await readJob(other)).state]).toEqual(["done", "queued"]);
  });

  test("queues a failed job again after a delay that doubles with each run, until it fails for good", async () => {
    const logs = captureLogs("warning");
    const jobId = await queue();
    const jobs = runner({
      [WORK]: {
        run: async (job) => {
          throw new WorkError(`Run ${job.attempts} fails.`);
        },
      },
    });
    let delays: number[] = [];

    try {
      expect(await jobs.poll()).toBe(1);

      delays = await mapInSequence([1, 2, 3], async (attempt) => {
        const job = await readJob(jobId);

        expect(job).toMatchObject({
          state: "queued",
          attempts: attempt,
          last_error: `Run ${attempt} fails.`,
        });
        expect(await jobs.poll()).toBe(0);

        const delay = job.run_at - now;

        now = job.run_at;
        expect(await jobs.poll()).toBe(1);

        return delay;
      });
    } finally {
      stopCapturingLogs();
    }

    expect(delays).toEqual([1000, 2000, 3000]);
    expect(await readJob(jobId)).toMatchObject({
      state: "failed",
      attempts: 4,
      last_error: "Run 4 fails.",
    });
    expect(logs.parsed().map((line) => line.level)).toEqual(["WARN", "WARN", "WARN", "ERROR"]);
  });

  test("takes again a running job whose lease has ended, and not one whose lease runs", async () => {
    const ended = await queue();
    const running = await queue();
    const runs: string[] = [];

    await database.db
      .updateTable("jobs")
      .set({
        state: "running",
        attempts: 1,
        locked_until: now,
      })
      .where("id", "=", ended)
      .execute();
    await database.db
      .updateTable("jobs")
      .set({
        state: "running",
        attempts: 1,
        locked_until: now + 1,
      })
      .where("id", "=", running)
      .execute();

    const jobs = runner({
      [WORK]: {
        run: async (job) => {
          runs.push(job.id);
        },
      },
    });

    expect(await jobs.poll()).toBe(1);
    expect(runs).toEqual([ended]);
    expect([await readJob(ended), await readJob(running)].map((job) => [job.state, job.attempts])).toEqual([
      ["done", 2],
      ["running", 1],
    ]);
  });

  test("gives up a job whose last allowed run never ended, instead of running it once more", async () => {
    const everyMs = 60 * MS_PER_MINUTE;
    const jobId = await queue();
    let runs = 0;

    // What a process that the job killed leaves behind at its last allowed run.
    await database.db
      .updateTable("jobs")
      .set({
        state: "running",
        attempts: TEST_SETTINGS.maxAttempts,
        locked_until: now,
      })
      .where("id", "=", jobId)
      .execute();

    const logs = captureLogs("error");

    try {
      await runner({
        [WORK]: {
          run: async () => {
            runs += 1;
          },
          everyMs,
        },
      }).poll();
    } finally {
      stopCapturingLogs();
    }

    expect(runs).toBe(0);
    expect(await readJob(jobId)).toMatchObject({
      state: "failed",
      attempts: TEST_SETTINGS.maxAttempts,
      locked_until: null,
      last_error: "The lease of the last run ran out before it ended.",
    });
    expect((await readJobs()).filter((job) => job.id !== jobId)).toMatchObject([
      {
        state: "queued",
        run_at: now + everyMs,
      },
    ]);
    expect(logs.parsed().map((line) => line.level)).toEqual(["ERROR"]);
  });

  test("queues a first run of a recurring type, then the next one in the transaction that ends a run", async () => {
    const everyMs = 1000;
    let runs = 0;
    const jobs = runner({
      tick: {
        run: async () => {
          runs += 1;
        },
        everyMs,
      },
    });

    expect(await jobs.poll()).toBe(1);
    expect(await jobs.poll()).toBe(0);

    now += everyMs;

    expect(await jobs.poll()).toBe(1);
    expect(runs).toBe(2);
    expect((await readJobs()).map((job) => [job.type, job.state, job.run_at])).toEqual([
      ["tick", "done", FIXTURE_NOW],
      ["tick", "done", FIXTURE_NOW + everyMs],
      ["tick", "queued", FIXTURE_NOW + 2 * everyMs],
    ]);
  });

  test("waits for the next scheduled run of a recurring type once a run has failed for good", async () => {
    const everyMs = 60 * MS_PER_MINUTE * 24;
    const jobs = runner({
      tick: {
        run: async () => {
          throw new WorkError("The run fails.");
        },
        everyMs,
      },
    });

    captureLogs("warning");

    try {
      expect(await jobs.poll()).toBe(1);

      await mapInSequence([1, 2, 3], async () => {
        const queued = (await readJobs()).find((job) => job.state === "queued");

        now = queued?.run_at ?? now;
        expect(await jobs.poll()).toBe(1);
      });
    } finally {
      stopCapturingLogs();
    }

    const failedAt = now;

    now += TEST_SETTINGS.pollIntervalMs;

    expect(await jobs.poll()).toBe(0);
    expect((await readJobs()).map((job) => [job.state, job.attempts, job.run_at])).toEqual([
      ["failed", TEST_SETTINGS.maxAttempts, expect.any(Number)],
      ["queued", 0, failedAt + everyMs],
    ]);
  });

  test("runs each job once when several runners take jobs at the same time", async () => {
    const jobIds = await Promise.all(Array.from({ length: SHARED_JOB_COUNT }, () => queue()));
    const runs: { readonly jobId: string; readonly runner: number }[] = [];
    const runners = Array.from({ length: RUNNER_COUNT }, (_, index) =>
      runner({
        [WORK]: {
          run: async (job) => {
            runs.push({
              jobId: job.id,
              runner: index,
            });
            await Bun.sleep(WORK_MS);
          },
        },
      }),
    );

    const counts = await Promise.all(runners.map(async (jobs) => await jobs.poll()));

    expect(counts.reduce((total, count) => total + count, 0)).toBe(SHARED_JOB_COUNT);
    expect(runs.map((run) => run.jobId).toSorted()).toEqual(jobIds.toSorted());
    expect((await readJobs()).every((job) => job.state === "done" && job.attempts === 1)).toBe(true);
    expect(new Set(runs.map((run) => run.runner)).size).toBeGreaterThan(1);
  });

  test("tells the job that runs to stop, and queues it again without counting that run", async () => {
    const jobId = await queue();
    const started = Promise.withResolvers<void>();
    const jobs = runner({
      [WORK]: {
        run: async (_job, signal) => {
          started.resolve();
          await new Promise((_, reject) => {
            signal.addEventListener("abort", () => {
              reject(new WorkError("The run is interrupted."));
            });
          });
        },
      },
    });

    jobs.start();
    await started.promise;
    await jobs.stop();

    expect(await readJob(jobId)).toMatchObject({
      state: "queued",
      attempts: 0,
      run_at: now,
      locked_until: null,
      last_error: null,
    });
  });

  test("stops once the job that runs has ended, and starts no job after it", async () => {
    const first = await queue();
    const second = await queue(WORK, now + 1);
    const started = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const jobs = runner({
      [WORK]: {
        run: async () => {
          started.resolve();
          await release.promise;
        },
      },
    });
    let stopped = false;

    jobs.start();
    await started.promise;
    now += 1;

    const stopping = jobs.stop().then(() => {
      stopped = true;
    });

    await Bun.sleep(STOP_WAIT_MS);

    expect(stopped).toBe(false);

    release.resolve();
    await stopping;

    expect([(await readJob(first)).state, (await readJob(second)).state]).toEqual(["done", "queued"]);
  });
});
