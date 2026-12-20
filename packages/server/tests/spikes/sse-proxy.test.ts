import { describe, expect, test } from "bun:test";
import { createEventsApp } from "../../spikes/sse-proxy/app";
import { EVENTS_PATH, SIGNAL_PATH } from "../../spikes/sse-proxy/config";
import { parseBlock, splitBlocks } from "../../spikes/sse-proxy/subscriber";
import { GROUP_CHANGED_EVENT, HEARTBEAT_COMMENT, READY_EVENT, SSE_RETRY_MS } from "../../src/services/events/sse";

/** Heartbeat interval short enough for a unit test. */
const TEST_HEARTBEAT_MS = 20;

/** Reader of the raw text of a stream, block by block. */
type BlockReader = {
  next: () => Promise<string>;
  cancel: () => Promise<void>;
};

/**
 * Reads the blocks of an SSE response one at a time.
 *
 * @param response - Response of the stream.
 * @returns The reader.
 */
function readBlocks(response: Response): BlockReader {
  if (!response.body) {
    throw new Error("The stream has no body.");
  }

  const reader = response.body.pipeThrough(new TextDecoderStream()).pipeThrough(splitBlocks()).getReader();

  return {
    async next(): Promise<string> {
      const { value, done } = await reader.read();

      if (done) {
        throw new Error("The stream ended before a full block.");
      }

      return value;
    },
    cancel(): Promise<void> {
      return reader.cancel();
    },
  };
}

describe("parseBlock", () => {
  test("reads the event name and joins the data lines", () => {
    expect(parseBlock("event: group-changed\ndata: a\ndata: b\nid: 3")).toMatchObject({
      kind: "event",
      event: "group-changed",
      data: "a\nb",
    });
  });

  test("names an event without event field message", () => {
    expect(parseBlock("data:x")).toMatchObject({ kind: "event", event: "message", data: "x" });
  });

  test("reads a comment", () => {
    expect(parseBlock(": heartbeat")).toMatchObject({ kind: "comment", text: "heartbeat" });
  });

  test("ignores a block with only a retry field", () => {
    expect(parseBlock("retry: 1000")).toBeUndefined();
  });
});

describe("spike SSE stream", () => {
  test("opens with the unbuffered headers, a retry delay and the ready event", async () => {
    const app = createEventsApp({ heartbeatMs: TEST_HEARTBEAT_MS });
    const response = await app.request(`${EVENTS_PATH}?user=alice`);
    const blocks = readBlocks(response);

    expect(response.headers.get("Content-Type")).toBe("text/event-stream");
    expect(response.headers.get("Cache-Control")).toBe("no-cache");
    expect(response.headers.get("X-Accel-Buffering")).toBe("no");
    expect(await blocks.next()).toBe(`event: ${READY_EVENT}\ndata: alice\nretry: ${SSE_RETRY_MS}`);
    await blocks.cancel();
  });

  test("writes a heartbeat comment at each interval", async () => {
    const app = createEventsApp({ heartbeatMs: TEST_HEARTBEAT_MS });
    const blocks = readBlocks(await app.request(`${EVENTS_PATH}?user=alice`));

    await blocks.next();
    expect(await blocks.next()).toBe(HEARTBEAT_COMMENT.trimEnd());
    expect(await blocks.next()).toBe(HEARTBEAT_COMMENT.trimEnd());
    await blocks.cancel();
  });

  test("delivers a signal to the streams of its user only", async () => {
    const app = createEventsApp({ heartbeatMs: 60_000 });
    const alice = readBlocks(await app.request(`${EVENTS_PATH}?user=alice`));
    const bob = readBlocks(await app.request(`${EVENTS_PATH}?user=bob`));

    await alice.next();
    await bob.next();

    const signal = await app.request(`${SIGNAL_PATH}?user=alice&group=g1`, { method: "POST" });

    expect(await signal.json()).toEqual({ delivered: 1 });
    expect(await alice.next()).toBe(`event: ${GROUP_CHANGED_EVENT}\ndata: {"groupId":"g1","seq":1}`);

    const nobody = await app.request(`${SIGNAL_PATH}?user=carol&group=g1`, { method: "POST" });

    expect(await nobody.json()).toEqual({ delivered: 0 });
    await alice.cancel();
    await bob.cancel();
  });

  test("rejects a stream without user", async () => {
    const app = createEventsApp({ heartbeatMs: TEST_HEARTBEAT_MS });

    expect((await app.request(EVENTS_PATH)).status).toBe(400);
  });
});
