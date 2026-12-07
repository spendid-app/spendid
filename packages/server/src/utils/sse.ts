/** Interval between two heartbeat comments of an SSE stream, below the read timeout of the reverse proxies. */
export const SSE_HEARTBEAT_MS = 25_000;

/** Delay a client waits before reconnecting, sent in the `retry` field of the first event of a stream. */
export const SSE_RETRY_MS = 1000;

/**
 * Delay a client waits before reconnecting after its stream was evicted, sent in a `retry` field before the end.
 *
 * A stream is evicted when its account opens one more than its limit. An account with more live clients than its
 * limit has each reconnection end another stream: this delay keeps their reconnections from evicting one another in a
 * fast loop.
 */
export const SSE_EVICTED_RETRY_MS = 60_000;

/**
 * Longest wait for the last bytes and the close of a stream that the server ends, before it aborts the stream.
 *
 * A client that stops reading leaves every write waiting: the end of its stream must not wait for it.
 */
export const SSE_END_TIMEOUT_MS = 5000;

/** Event written as soon as a stream opens, so that its headers and a first byte cross the proxy at once. */
export const READY_EVENT = "ready";

/** Event telling that a group moved to a new log number. */
export const GROUP_CHANGED_EVENT = "group-changed";

/** Comment line written as a heartbeat; `EventSource` ignores comments. */
export const HEARTBEAT_COMMENT = ": heartbeat\n\n";
