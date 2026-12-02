import type { SSEStreamingApi } from "hono/streaming";
import type { GroupChanged } from "../models/events";
import { createLogger } from "../utils/logger";
import type { OpenStreams } from "../utils/shutdown";
import { GROUP_CHANGED_EVENT, HEARTBEAT_COMMENT, READY_EVENT, SSE_RETRY_MS } from "../utils/sse";
import type { UserStreams } from "../utils/user-streams";

const log = createLogger("sync");

/** What the event stream of an account needs from the server. */
export type EventStreamDependencies = {
  /** Open streams by account, which the signals of the group logs are written to. */
  readonly userStreams: UserStreams;
  /** Streams that the shutdown closes. */
  readonly openStreams: OpenStreams;
  /** Interval between two heartbeats, in milliseconds. */
  readonly heartbeatMs: number;
};

/** Writes the signal that a group reached a log number. */
async function writeGroupChanged(sse: SSEStreamingApi, groupId: string, seq: number): Promise<void> {
  const signal: GroupChanged = {
    groupId,
    seq,
  };

  await sse.writeSSE({
    event: GROUP_CHANGED_EVENT,
    data: JSON.stringify(signal),
  });
}

/**
 * Serves the event stream of an account until the client goes away or the server stops.
 *
 * The stream first writes a `ready` event with the `retry` delay, then a heartbeat comment at each interval; in
 * between, it gets a `group-changed` event each time a group of the account moves on. It carries no replay: a client
 * that reconnects synchronizes all its groups.
 *
 * @param dependencies - Registries of the open streams and interval of the heartbeats.
 * @param userId - Account that opened the stream.
 * @param sse - Stream of the response.
 * @returns Resolves once the stream ended.
 */
export async function serveEventStream(
  dependencies: EventStreamDependencies,
  userId: string,
  sse: SSEStreamingApi,
): Promise<void> {
  const ended = Promise.withResolvers<void>();
  const heartbeat = setInterval(function writeHeartbeat(): void {
    void sse.write(HEARTBEAT_COMMENT);
  }, dependencies.heartbeatMs);

  function end(): void {
    clearInterval(heartbeat);
    ended.resolve();
  }

  const forgetSignals = dependencies.userStreams.add(userId, {
    send: async (groupId, seq) => await writeGroupChanged(sse, groupId, seq),
  });
  const forgetShutdown = dependencies.openStreams.add({
    close: async () => {
      end();
      await sse.close();
    },
  });

  sse.onAbort(end);
  log.debug("An event stream is open.", { userId });

  try {
    await sse.writeSSE({
      event: READY_EVENT,
      data: "{}",
      retry: SSE_RETRY_MS,
    });
    await ended.promise;
  } finally {
    forgetSignals();
    forgetShutdown();
    log.debug("An event stream is closed.", { userId });
  }
}
