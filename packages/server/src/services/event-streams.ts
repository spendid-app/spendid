import type { SSEStreamingApi } from "hono/streaming";
import type { GroupChanged } from "../models/events";
import { createLogger } from "../utils/logger";
import type { OpenStreams } from "../utils/shutdown";
import { mapInSequence } from "../utils/sequence";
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
  /** Longest wait for the last bytes and the close of a stream that the server ends, before it aborts the stream. */
  readonly endTimeoutMs: number;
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

/**
 * Writes the last bytes of a stream and closes it, or aborts it once the timeout is over.
 *
 * A client that stops reading leaves the writes waiting; aborting the stream releases them.
 *
 * @param lastBytes - Written before the close; nothing when empty.
 * @param timeoutMs - Longest wait for the write and the close.
 */
async function closeWithin(sse: SSEStreamingApi, lastBytes: string, timeoutMs: number): Promise<void> {
  const late = Promise.withResolvers<boolean>();
  const timeout = setTimeout(() => {
    late.resolve(false);
  }, timeoutMs);

  async function writeAndClose(): Promise<boolean> {
    if (lastBytes !== "") {
      await sse.write(lastBytes);
    }

    await sse.close();

    return true;
  }

  try {
    if (!(await Promise.race([writeAndClose(), late.promise]))) {
      log.debug("An event stream took too long to close and is aborted.", { timeoutMs });
      sse.abort();
    }
  } finally {
    clearTimeout(timeout);
  }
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
 * between, it gets a `group-changed` event each time a group of the account moves on. A signal that comes before the
 * `ready` event waits for it, keeping the last number of each group. It carries no replay: a client that reconnects
 * synchronizes all its groups.
 *
 * The stream ends at once when its session is revoked in this process, and otherwise at the first heartbeat that
 * finds its session revoked or expired. It also ends when its account opens a stream beyond its limit while it is the
 * oldest: it then sets a longer `retry` delay before closing, so that clients beyond the limit take turns slowly. A
 * stream that the server ends, or that the shutdown closes, is aborted when its client does not take its last bytes
 * within the timeout of the dependencies.
 *
 * @param dependencies - Registries of the open streams, interval of the heartbeats, check of the session and timeout
 *   of the end.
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
  const signalsBeforeReady = new Map<string, number>();
  let ready = false;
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
    await closeWithin(sse, `retry: ${RETRY_AFTER_END_MS[reason]}\n\n`, dependencies.endTimeoutMs);
    log.debug("The server ended an event stream.", {
      userId,
      reason,
    });
  }

  async function send(groupId: string, seq: number): Promise<void> {
    if (ready) {
      await writeGroupChanged(sse, groupId, seq);
    } else {
      signalsBeforeReady.set(groupId, Math.max(seq, signalsBeforeReady.get(groupId) ?? seq));
    }
  }

  /**
   * Checks the session again once the stream is registered, then writes the `ready` event and the waiting signals.
   *
   * A revocation committed while the stream was opening still ends it; a stream ended in the meantime gets no event.
   */
  async function open(): Promise<void> {
    if (!(await isStillLive(dependencies.isSessionLive, sessionId))) {
      await end("revoked");

      return;
    }

    if (stopped) {
      return;
    }

    await sse.writeSSE({
      event: READY_EVENT,
      data: "{}",
      retry: SSE_RETRY_MS,
    });
    ready = true;
    await mapInSequence([...signalsBeforeReady], async ([groupId, seq]) => {
      await writeGroupChanged(sse, groupId, seq);
    });
    signalsBeforeReady.clear();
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
    send,
    end,
  });
  const forgetShutdown = dependencies.openStreams.add({
    close: async () => {
      stop();
      await closeWithin(sse, "", dependencies.endTimeoutMs);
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
