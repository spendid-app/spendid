import { RETRY_MS } from "./config";

/** What a subscriber saw on its stream, in order. */
export type StreamEntry =
  | {
      /** An event with its name and data. */
      kind: "event";
      event: string;
      data: string;
      at: number;
    }
  | {
      /** A comment line, such as a heartbeat. */
      kind: "comment";
      text: string;
      at: number;
    }
  | {
      /** The connection ended or failed; the subscriber reconnects. */
      kind: "closed";
      at: number;
    };

/** Predicate over the entries of a stream. */
export type EntryPredicate = (entry: StreamEntry) => boolean;

/** A waiter of {@link Subscriber.waitFor}, resolved by the first matching entry. */
type Waiter = {
  from: number;
  predicate: EntryPredicate;
  resolve: (entry: StreamEntry) => void;
};

/**
 * Parses one SSE block (the lines between two blank lines) into an entry.
 *
 * Only the fields the spike uses are read: `event`, `data` and comments; `id` and `retry` are ignored.
 *
 * @param block - Lines of the block.
 * @returns The entry, or `undefined` for a block without any event or comment.
 */
export function parseBlock(block: string): StreamEntry | undefined {
  const at = Date.now();
  const data: string[] = [];
  let event = "message";
  let comment: string | undefined;

  for (const line of block.split(/\r\n|\r|\n/)) {
    if (line.startsWith(":")) {
      comment = line.slice(1).trim();
      continue;
    }

    const colon = line.indexOf(":");
    const field = colon === -1 ? line : line.slice(0, colon);
    const value = colon === -1 ? "" : line.slice(colon + 1).replace(/^ /, "");

    if (field === "event") {
      event = value;
    } else if (field === "data") {
      data.push(value);
    }
  }

  if (data.length > 0) {
    return {
      kind: "event",
      event,
      data: data.join("\n"),
      at,
    };
  }

  if (comment !== undefined) {
    return {
      kind: "comment",
      text: comment,
      at,
    };
  }

  return undefined;
}

/**
 * Splits decoded SSE text into blocks as it arrives, without waiting for the end of the response.
 *
 * @returns A stream of blocks, one per blank-line-terminated group of lines.
 */
export function splitBlocks(): TransformStream<string, string> {
  let buffer = "";

  return new TransformStream<string, string>({
    transform(chunk: string, controller: TransformStreamDefaultController<string>): void {
      const blocks = (buffer + chunk).split(/\r\n\r\n|\n\n|\r\r/);

      buffer = blocks.pop() ?? "";

      for (const block of blocks) {
        controller.enqueue(block);
      }
    },
  });
}

/**
 * Client of one SSE stream that reconnects after each cut, like `EventSource`, and records what it receives.
 */
export class Subscriber {
  /** Everything the stream delivered, in order of arrival. */
  readonly entries: StreamEntry[] = [];

  private readonly url: string;
  private readonly headers: Record<string, string>;
  private readonly controller = new AbortController();
  private waiters: Waiter[] = [];
  private running: Promise<void> | undefined;

  /**
   * Creates a subscriber; nothing is opened before {@link Subscriber.start}.
   *
   * @param url - URL of the stream.
   * @param headers - Headers of every request, such as `Host`.
   */
  constructor(url: string, headers: Record<string, string>) {
    this.url = url;
    this.headers = headers;
  }

  /** Opens the stream and keeps reopening it until {@link Subscriber.stop}. */
  start(): void {
    this.running = this.run();
  }

  /** Closes the stream for good. */
  async stop(): Promise<void> {
    this.controller.abort();
    await this.running;
  }

  /**
   * Waits for the first entry that matches, received at or after an index of {@link Subscriber.entries}.
   *
   * @param predicate - Entry to wait for.
   * @param from - First index to look at; entries already received from there count.
   * @param timeoutMs - Longest wait.
   * @returns The matching entry.
   */
  waitFor(predicate: EntryPredicate, from: number, timeoutMs: number): Promise<StreamEntry> {
    const found = this.entries.slice(from).find(predicate);

    if (found) {
      return Promise.resolve(found);
    }

    const { promise, resolve, reject } = Promise.withResolvers<StreamEntry>();
    const waiter: Waiter = {
      from,
      predicate,
      resolve,
    };
    const timer = setTimeout(() => {
      this.waiters = this.waiters.filter((other) => other !== waiter);
      reject(new Error(`No matching entry on ${this.url} within ${timeoutMs} ms.`));
    }, timeoutMs);

    waiter.resolve = function settle(entry: StreamEntry): void {
      clearTimeout(timer);
      resolve(entry);
    };
    this.waiters.push(waiter);

    return promise;
  }

  /**
   * Records an entry and settles the waiters it matches.
   *
   * @param entry - Entry received.
   */
  private record(entry: StreamEntry): void {
    const index = this.entries.push(entry) - 1;
    const matched = this.waiters.filter((waiter) => index >= waiter.from && waiter.predicate(entry));

    this.waiters = this.waiters.filter((waiter) => !matched.includes(waiter));

    for (const waiter of matched) {
      waiter.resolve(entry);
    }
  }

  /**
   * Reads one connection to its end, recording each entry.
   *
   * @param signal - Aborts the request when the subscriber stops.
   */
  private async read(signal: AbortSignal): Promise<void> {
    const response = await fetch(this.url, {
      signal,
      headers: {
        ...this.headers,
        Accept: "text/event-stream",
      },
    });

    if (!response.ok || !response.body) {
      return;
    }

    await response.body
      .pipeThrough(new TextDecoderStream())
      .pipeThrough(splitBlocks())
      .pipeTo(
        new WritableStream<string>({
          write: (block: string): void => {
            const entry = parseBlock(block);

            if (entry) {
              this.record(entry);
            }
          },
        }),
      );
  }

  /** Reads the stream, then records the cut and reconnects after the retry delay, until stopped. */
  private async run(): Promise<void> {
    const { signal } = this.controller;

    try {
      await this.read(signal);
    } catch {
      // A refused connection or a cut stream: both end in a reconnection.
    }

    if (signal.aborted) {
      return;
    }

    this.record({
      kind: "closed",
      at: Date.now(),
    });
    await Bun.sleep(RETRY_MS);

    return this.run();
  }
}
