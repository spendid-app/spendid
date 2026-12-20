import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { sql } from "kysely";
import { OpenStreams, type ShutdownTargets, shutdown, stopOnSigterm } from "../../src/utils/shutdown";
import { openEmptyDatabase } from "../db/databases";
import type { TestDatabase } from "../db/databases";
import { type CapturedLogs, captureLogs, stopCapturingLogs } from "../support/logs";
import { rejectionOf } from "../support/rejection";

/** Steps of the shutdown, in the order they ran. */
type Steps = string[];

type Exit = {
  readonly code: Promise<number>;
  readonly call: (code: number) => void;
};

function waitForExit(): Exit {
  const { promise, resolve } = Promise.withResolvers<number>();

  return { code: promise, call: resolve };
}

function recordStream(steps: Steps, name: string): { readonly close: () => void } {
  return {
    close: (): void => {
      steps.push(`close ${name}`);
    },
  };
}

describe("shutdown", () => {
  let database: TestDatabase;
  let logs: CapturedLogs;

  beforeEach(async () => {
    database = await openEmptyDatabase("sqlite");
    logs = captureLogs("info");
  });

  afterEach(async () => {
    stopCapturingLogs();
    await database.destroy();
  });

  function targets(steps: Steps, exit: Exit, streams: OpenStreams): ShutdownTargets {
    return {
      server: {
        stop: async (): Promise<void> => {
          steps.push("stop server");
        },
      },
      streams,
      jobs: {
        stop: async (): Promise<void> => {
          steps.push("stop jobs");
        },
      },
      database: {
        destroy: async (): Promise<void> => {
          await database.db.destroy();
          steps.push("close database");
        },
      },
      exit: (code: number): void => {
        steps.push(`exit ${code}`);
        exit.call(code);
      },
    };
  }

  test("on SIGTERM, stops the server, closes the registered streams and the database, then exits with 0", async () => {
    const steps: Steps = [];
    const exit = waitForExit();
    const streams = new OpenStreams();

    streams.add(recordStream(steps, "first stream"));
    streams.add(recordStream(steps, "second stream"));
    await sql`select 1`.execute(database.db);
    stopOnSigterm(targets(steps, exit, streams));
    process.emit("SIGTERM", "SIGTERM");

    expect(await exit.code).toBe(0);
    expect(steps).toEqual([
      "stop server",
      "close first stream",
      "close second stream",
      "stop jobs",
      "close database",
      "exit 0",
    ]);
    expect(await rejectionOf(sql`select 1`.execute(database.db))).toBeInstanceOf(Error);
    expect(logs.parsed().map((line) => line.message)).toEqual(["The server is stopping.", "The server stopped."]);
  });

  test("logs each step of the shutdown at the debug level, in order", async () => {
    logs = captureLogs("debug");
    await shutdown(targets([], waitForExit(), new OpenStreams()));

    expect(logs.parsed().map((line) => [line.level, line.message])).toEqual([
      ["INFO", "The server is stopping."],
      ["DEBUG", "The server no longer accepts connections; the open streams are closing."],
      ["DEBUG", "The open streams are closed; waiting for the job in progress."],
      ["DEBUG", "The job runner is stopped; waiting for the requests in progress."],
      ["DEBUG", "The requests in progress are done; the database is closing."],
      ["DEBUG", "The database is closed."],
      ["INFO", "The server stopped."],
    ]);
  });

  test("does not close a stream that ended before the shutdown", async () => {
    const steps: Steps = [];
    const exit = waitForExit();
    const streams = new OpenStreams();
    const removeEnded = streams.add(recordStream(steps, "ended stream"));

    streams.add(recordStream(steps, "open stream"));
    removeEnded();
    await shutdown(targets(steps, exit, streams));

    expect(steps).toEqual(["stop server", "close open stream", "stop jobs", "close database", "exit 0"]);
  });

  test("logs the error and exits with 1 when a step fails", async () => {
    const steps: Steps = [];
    const exit = waitForExit();
    const streams = new OpenStreams();

    streams.add({
      close: (): never => {
        throw new Error("The stream could not be closed.");
      },
    });
    await shutdown(targets(steps, exit, streams));

    expect(await exit.code).toBe(1);
    expect(logs.parsed().map((line) => [line.level, line.message])).toEqual([
      ["INFO", "The server is stopping."],
      ["ERROR", "The server could not stop cleanly."],
    ]);
  });
});
