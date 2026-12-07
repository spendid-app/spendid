import { describe, expect, test } from "bun:test";
import { SSEStreamingApi } from "hono/streaming";
import { serveEventStream } from "../src/services/event-streams";
import type { EventStreamDependencies, SessionCheck } from "../src/services/event-streams";
import { OpenStreams } from "../src/utils/shutdown";
import { SSE_EVICTED_RETRY_MS, SSE_RETRY_MS } from "../src/utils/sse";
import { UserStreams } from "../src/utils/user-streams";
import { captureLogs, stopCapturingLogs } from "./logs";

/** Interval long enough that no heartbeat is written during a test. */
const SILENT_HEARTBEAT_MS = 60_000;

/** Interval of the tests that wait for a heartbeat. */
const TEST_HEARTBEAT_MS = 20;

const ALICE_PHONE = {
  userId: "alice",
  sessionId: "phone",
};

/** A stream of a response, with the text its server side wrote. */
type TestStream = {
  readonly sse: SSEStreamingApi;
  /** Resolves with all that was written, once the server side closes the stream. */
  readonly written: Promise<string>;
};

/** Longest wait for the last bytes of an ended stream in these tests. */
const TEST_END_TIMEOUT_MS = 20;

/** Longest wait for a stream that the server must abort. */
const ABORT_DEADLINE_MS = 1000;

/** Pause between two looks at whether a stream was aborted. */
const POLL_MS = 5;

/**
 * Creates the stream of a client that never reads it: once its first bytes fill the queue, every write waits.
 *
 * @returns The stream, whose response is never read.
 */
function unreadStream(): SSEStreamingApi {
  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();

  return new SSEStreamingApi(writable, readable);
}

async function waitUntilAborted(sse: SSEStreamingApi): Promise<void> {
  const deadline = performance.now() + ABORT_DEADLINE_MS;

  while (!sse.aborted && performance.now() < deadline) {
    // oxlint-disable-next-line no-await-in-loop -- each look waits for the timeout of the end to run out
    await Bun.sleep(POLL_MS);
  }
}

function newStream(): TestStream {
  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
  const [served, read] = readable.tee();

  return {
    sse: new SSEStreamingApi(writable, served),
    written: new Response(read).text(),
  };
}

const failingCheck: SessionCheck = async () => await Promise.reject(new Error("The database went away."));

async function liveSession(): Promise<boolean> {
  return await Promise.resolve(true);
}

function dependencies(overrides: Partial<EventStreamDependencies> = {}): EventStreamDependencies {
  return {
    userStreams: new UserStreams(),
    openStreams: new OpenStreams(),
    heartbeatMs: SILENT_HEARTBEAT_MS,
    isSessionLive: liveSession,
    endTimeoutMs: TEST_END_TIMEOUT_MS,
    ...overrides,
  };
}

describe("serveEventStream", () => {
  test("registers the stream while it is open and forgets it once the client goes away", async () => {
    const userStreams = new UserStreams();
    const { sse } = newStream();
    const served = serveEventStream(dependencies({ userStreams }), ALICE_PHONE, sse);

    expect(userStreams.streamsOf(["alice"])).toHaveLength(1);

    sse.abort();
    await served;

    expect(userStreams.isEmpty()).toBe(true);
  });

  test("ends and closes the stream when the shutdown closes the open streams", async () => {
    const openStreams = new OpenStreams();
    const userStreams = new UserStreams();
    const { sse } = newStream();
    const served = serveEventStream(
      dependencies({
        userStreams,
        openStreams,
      }),
      ALICE_PHONE,
      sse,
    );

    await openStreams.closeAll();
    await served;

    expect(sse.closed).toBe(true);
    expect(userStreams.isEmpty()).toBe(true);
  });

  test("ends without a ready event when its session was revoked while it opened", async () => {
    const userStreams = new UserStreams();
    const { sse, written } = newStream();

    await serveEventStream(
      dependencies({
        userStreams,
        isSessionLive: async () => await Promise.resolve(false),
      }),
      ALICE_PHONE,
      sse,
    );

    expect(await written).toBe(`retry: ${SSE_RETRY_MS}\n\n`);
    expect(userStreams.isEmpty()).toBe(true);
  });

  test("ends at the first heartbeat that finds its session revoked or expired", async () => {
    const userStreams = new UserStreams();
    const { sse, written } = newStream();
    let live = true;

    const served = serveEventStream(
      dependencies({
        userStreams,
        heartbeatMs: TEST_HEARTBEAT_MS,
        isSessionLive: async () => await Promise.resolve(live),
      }),
      ALICE_PHONE,
      sse,
    );

    live = false;
    await served;

    expect(await written).toEndWith(`retry: ${SSE_RETRY_MS}\n\n`);
    expect(sse.closed).toBe(true);
    expect(userStreams.isEmpty()).toBe(true);
  });

  test("stays open and logs the error when the session cannot be checked", async () => {
    const logs = captureLogs("error");
    const { sse, written } = newStream();

    try {
      const served = serveEventStream(
        dependencies({
          heartbeatMs: TEST_HEARTBEAT_MS,
          isSessionLive: failingCheck,
        }),
        ALICE_PHONE,
        sse,
      );

      await Bun.sleep(TEST_HEARTBEAT_MS * 3);
      sse.abort();
      await sse.close();
      await served;

      expect(await written).toContain(": heartbeat");
      expect(logs.lines.join("\n")).toContain("The session of an event stream could not be checked");
    } finally {
      stopCapturingLogs();
    }
  });

  test("tells an evicted client to wait longer before it reconnects, then closes its stream", async () => {
    const userStreams = new UserStreams(1);
    const oldest = newStream();
    const newest = newStream();
    const servedOldest = serveEventStream(dependencies({ userStreams }), ALICE_PHONE, oldest.sse);
    const servedNewest = serveEventStream(dependencies({ userStreams }), ALICE_PHONE, newest.sse);

    await servedOldest;

    expect(await oldest.written).toEndWith(`retry: ${SSE_EVICTED_RETRY_MS}\n\n`);
    expect(userStreams.streamsOf(["alice"])).toHaveLength(1);

    newest.sse.abort();
    await newest.sse.close();
    await servedNewest;
  });

  test("aborts an evicted stream whose client never reads, once its last bytes wait too long", async () => {
    const userStreams = new UserStreams(1);
    const unread = unreadStream();
    const newest = newStream();
    const servedUnread = serveEventStream(dependencies({ userStreams }), ALICE_PHONE, unread);

    await Bun.sleep(TEST_END_TIMEOUT_MS);
    // The ready event filled the queue of the client: this signal waits, and so would the last bytes of the stream.
    void userStreams.streamsOf(["alice"])[0]?.send("trip", 1);

    const servedNewest = serveEventStream(dependencies({ userStreams }), ALICE_PHONE, newest.sse);

    await servedUnread;
    await waitUntilAborted(unread);

    expect(unread.aborted).toBe(true);

    newest.sse.abort();
    await newest.sse.close();
    await servedNewest;
  });

  test("writes the signals that come before the ready event after it, the last number of each group", async () => {
    const userStreams = new UserStreams();
    const sessionChecked = Promise.withResolvers<boolean>();
    const { sse, written } = newStream();
    const served = serveEventStream(
      dependencies({
        userStreams,
        isSessionLive: async () => await sessionChecked.promise,
      }),
      ALICE_PHONE,
      sse,
    );
    const [stream] = userStreams.streamsOf(["alice"]);

    await stream?.send("trip", 3);
    await stream?.send("trip", 4);
    sessionChecked.resolve(true);
    await Bun.sleep(TEST_END_TIMEOUT_MS);
    sse.abort();
    await sse.close();
    await served;

    expect(await written).toBe(
      `event: ready\ndata: {}\nretry: ${SSE_RETRY_MS}\n\n` +
        'event: group-changed\ndata: {"groupId":"trip","seq":4}\n\n',
    );
  });
});
