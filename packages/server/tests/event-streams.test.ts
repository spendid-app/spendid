import { describe, expect, test } from "bun:test";
import { SSEStreamingApi } from "hono/streaming";
import { serveEventStream } from "../src/services/event-streams";
import { OpenStreams } from "../src/utils/shutdown";
import { UserStreams } from "../src/utils/user-streams";

/** Interval long enough that no heartbeat is written during a test. */
const SILENT_HEARTBEAT_MS = 60_000;

function newStream(): SSEStreamingApi {
  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();

  return new SSEStreamingApi(writable, readable);
}

describe("serveEventStream", () => {
  test("registers the stream while it is open and forgets it once the client goes away", async () => {
    const userStreams = new UserStreams();
    const sse = newStream();
    const served = serveEventStream(
      {
        userStreams,
        openStreams: new OpenStreams(),
        heartbeatMs: SILENT_HEARTBEAT_MS,
      },
      "alice",
      sse,
    );

    expect(userStreams.streamsOf(["alice"])).toHaveLength(1);

    sse.abort();
    await served;

    expect(userStreams.isEmpty()).toBe(true);
  });

  test("ends and closes the stream when the shutdown closes the open streams", async () => {
    const openStreams = new OpenStreams();
    const userStreams = new UserStreams();
    const sse = newStream();
    const served = serveEventStream(
      {
        userStreams,
        openStreams,
        heartbeatMs: SILENT_HEARTBEAT_MS,
      },
      "alice",
      sse,
    );

    await openStreams.closeAll();
    await served;

    expect(sse.closed).toBe(true);
    expect(userStreams.isEmpty()).toBe(true);
  });
});
