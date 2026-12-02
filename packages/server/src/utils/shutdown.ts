import { createLogger } from "./logger";

const log = createLogger("shutdown");

/** Stream a client keeps open, such as an SSE stream, which the server closes when it stops. */
export type OpenStream = {
  readonly close: () => void | Promise<void>;
};

/** Streams open at a given time, so that the shutdown closes them before the server exits. */
export class OpenStreams {
  readonly #streams = new Set<OpenStream>();

  /**
   * Registers a stream until it ends.
   *
   * @param stream - Stream that was just opened.
   * @returns Unregisters the stream, to call when it ends on its own.
   */
  add(stream: OpenStream): () => void {
    this.#streams.add(stream);

    return (): void => {
      this.#streams.delete(stream);
    };
  }

  /** Closes every registered stream and forgets them, resolving once they are all closed. */
  async closeAll(): Promise<void> {
    const streams = [...this.#streams];

    this.#streams.clear();
    await Promise.all(streams.map(async (stream) => await stream.close()));
  }
}

/** What the shutdown stops, closes and ends, in that order. */
export type ShutdownTargets = {
  /** HTTP server: `stop` refuses new connections and resolves once the open ones have ended. */
  readonly server: { readonly stop: () => Promise<void> };
  readonly streams: OpenStreams;
  /** Job runner: `stop` tells the job that runs to end and resolves once it has; no job starts after it. */
  readonly jobs: { readonly stop: () => Promise<void> };
  /** Database: `destroy` closes the PostgreSQL pool or the SQLite file. */
  readonly database: { readonly destroy: () => Promise<void> };
  /** Ends the process with an exit code. */
  readonly exit: (code: number) => void;
};

/**
 * Stops the server cleanly, then exits.
 *
 * It refuses new requests, closes the open streams, stops the job runner, waits for the requests in progress and
 * closes the database.
 *
 * @returns Resolves once `exit` was called: with 0, or with 1 after logging the error when a step failed.
 */
export async function shutdown(targets: ShutdownTargets): Promise<void> {
  log.info("The server is stopping.");

  try {
    const stopped = targets.server.stop();

    log.debug("The server no longer accepts connections; the open streams are closing.");
    await targets.streams.closeAll();
    log.debug("The open streams are closed; waiting for the job in progress.");
    await targets.jobs.stop();
    log.debug("The job runner is stopped; waiting for the requests in progress.");
    await stopped;
    log.debug("The requests in progress are done; the database is closing.");
    await targets.database.destroy();
    log.debug("The database is closed.");
  } catch (error) {
    log.error("The server could not stop cleanly.", error);
    targets.exit(1);

    return;
  }

  log.info("The server stopped.");
  targets.exit(0);
}

/**
 * Runs {@link shutdown} when the process receives `SIGTERM`, as `docker stop` sends it.
 */
export function stopOnSigterm(targets: ShutdownTargets): void {
  process.once("SIGTERM", function handleSigterm(): void {
    void shutdown(targets);
  });
}
