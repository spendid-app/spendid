/** Interval between two heartbeat comments of an SSE stream, below the read timeout of the reverse proxies. */
export const SSE_HEARTBEAT_MS = 25_000;

/** Delay a client waits before reconnecting, sent in the `retry` field of the first event of a stream. */
export const SSE_RETRY_MS = 1000;

/** Event written as soon as a stream opens, so that its headers and a first byte cross the proxy at once. */
export const READY_EVENT = "ready";

/** Event telling that a group moved to a new log number. */
export const GROUP_CHANGED_EVENT = "group-changed";

/** Comment line written as a heartbeat; `EventSource` ignores comments. */
export const HEARTBEAT_COMMENT = ": heartbeat\n\n";
