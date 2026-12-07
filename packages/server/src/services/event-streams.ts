import type { SSEStreamingApi } from "hono/streaming";
import type { GroupChanged } from "../models/events";
import { createLogger } from "../utils/logger";
import type { OpenStreams } from "../utils/shutdown";
import { GROUP_CHANGED_EVENT, HEARTBEAT_COMMENT, READY_EVENT, SSE_EVICTED_RETRY_MS, SSE_RETRY_MS } from "../utils/sse";
import type { StreamEnd, UserStreams } from "../utils/user-streams";

const log = createLogger("sync");

/** Tells whether a session is still valid: neither revoked nor expired. */
export type SessionCheck = (sessionId: string) => Promise<boolean>;

/** What the event stream of an account needs from the server. */
export type EventStreamDependencies = {
  /** Open streams by account, which the signals of the group logs are written to. */
  readonly userStreams: UserStreams;
  /** Streams that the shutdown closes. */
  readonly openStreams: OpenStreams;
  /** Interval between two heartbeats, in milliseconds. */
  readonly heartbeatMs: number;
  /** Checks the session of the stream once it is registered, then at each heartbeat. */
  readonly isSessionLive: SessionCheck;
};

/** Session a stream is opened with, and its account. */
export type StreamSession = {
  readonly userId: string;
  readonly sessionId: string;
};

/** Delay a client waits before reconnecting after the server ended its stream, by reason. */
const RETRY_AFTER_END_MS: Readonly<Record<StreamEnd, number>> = {
  revoked: SSE_RETRY_MS,
  evicted: SSE_EVICTED_RETRY_MS,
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

/** Checks a session, keeping the stream open when the check itself fails. */
async function isStillLive(isSessionLive: SessionCheck, sessionId: string): Promise<boolean> {
  try {
    return await isSessionLive(sessionId);
  } catch (error) {
    log.error("The session of an event stream could not be checked; the stream stays open.", error);

    return true;
  }
}

/**
 * Serves the event stream of an account until the client goes away, its session ends or the server stops.
 *
 * The stream first writes a `ready` event with the `retry` delay, then a heartbeat comment at each interval; in
 * between, it gets a `group-changed` event each time a group of the account moves on. It carries no replay: a client
 * that reconnects synchronizes all its groups.
 *
 * The stream ends at once when its session is revoked in this process, and otherwise at the first heartbeat that
 * finds its session revoked or expired. It also ends when its account opens a stream beyond its limit while it is the
 * oldest: it then sets a longer `retry` delay before closing, so that clients beyond the limit take turns slowly.
 *
 * @param dependencies - Registries of the open streams, interval of the heartbeats and check of the session.
 * @param session - Account and session that opened the stream.
 * @param sse - Stream of the response.
 * @returns Resolves once the stream ended.
 */
export async function serveEventStream(
  dependencies: EventStreamDependencies,
  session: StreamSession,
  sse: SSEStreamingApi,
): Promise<void> {
  const { userId, sessionId } = session;
  const ended = Promise.withResolvers<void>();
  let stopped = false;

  function stop(): void {
    stopped = true;
    clearInterval(heartbeat);
    ended.resolve();
  }

  async function end(reason: StreamEnd): Promise<void> {
    if (stopped) {
      return;
    }

    stop();
    await sse.write(`retry: ${RETRY_AFTER_END_MS[reason]}\n\n`);
    await sse.close();
    log.debug("The server ended an event stream.", {
      userId,
      reason,
    });
  }

  /**
   * Checks the session again once the stream is registered, then writes the `ready` event.
   *
   * A revocation committed while the stream was opening still ends it; a stream ended in the meantime gets no event.
   */
  async function open(): Promise<void> {
    if (!(await isStillLive(dependencies.isSessionLive, sessionId))) {
      await end("revoked");
    } else if (!stopped) {
      await sse.writeSSE({
        event: READY_EVENT,
        data: "{}",
        retry: SSE_RETRY_MS,
      });
    }
  }

  async function beat(): Promise<void> {
    if (await isStillLive(dependencies.isSessionLive, sessionId)) {
      await sse.write(HEARTBEAT_COMMENT);
    } else {
      await end("revoked");
    }
  }

  const heartbeat = setInterval(function writeHeartbeat(): void {
    void beat();
  }, dependencies.heartbeatMs);
  const forgetSignals = dependencies.userStreams.add(userId, {
    sessionId,
    send: async (groupId, seq) => await writeGroupChanged(sse, groupId, seq),
    end,
  });
  const forgetShutdown = dependencies.openStreams.add({
    close: async () => {
      stop();
      await sse.close();
    },
  });

  sse.onAbort(stop);
  log.debug("An event stream is open.", { userId });

  try {
    await open();
    await ended.promise;
  } finally {
    forgetSignals();
    forgetShutdown();
    log.debug("An event stream is closed.", { userId });
  }
}
