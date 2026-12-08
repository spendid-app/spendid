/** Interval between two heartbeats of an SSE stream, below the 60 s read timeout of the proxies. */
export const HEARTBEAT_MS = 25_000;

/**
 * Seconds Bun waits on a silent connection before closing it.
 *
 * Bun closes a connection after 10 s without any byte by default, which would cut every stream between two heartbeats.
 */
export const IDLE_TIMEOUT_S = 60;

/** Delay the client waits before reconnecting, sent to it in the `retry` field of the stream. */
export const RETRY_MS = 1000;

/** Port of the spike server, the one the proxy examples forward to. */
export const SERVER_PORT = 3000;

/** Path of the SSE stream; the user is given by the `user` query parameter. */
export const EVENTS_PATH = "/v1/events";

/** Path that emits a signal to a user, through the `user` and `group` query parameters. */
export const SIGNAL_PATH = "/signal";

/** Path of the liveness route, used to wait until a proxy forwards requests. */
export const HEALTH_PATH = "/health";

/** Routes of the server that the example configurations keep off the public domain. */
export const PRIVATE_PATHS: readonly string[] = ["/ready"];

/** Status a proxy answers for a route it keeps private, as for an unknown route. */
export const PRIVATE_PATH_STATUS = 404;

/** Name of the event sent once a stream is subscribed. */
export const READY_EVENT = "ready";

/** Name of the event announcing that a group changed. */
export const GROUP_CHANGED_EVENT = "group-changed";

/** Comment line written as a heartbeat; a comment is ignored by `EventSource`. */
export const HEARTBEAT_COMMENT = "heartbeat";

/** Security headers of the server that a proxy forwards as they are. */
export const SERVER_SECURITY_HEADERS: readonly string[] = [
  "content-security-policy",
  "referrer-policy",
  "permissions-policy",
  "x-content-type-options",
  "x-frame-options",
];

/** `Strict-Transport-Security` that the proxy examples add. */
const HSTS = "max-age=31536000";

/** A proxy of the smoke test: its Compose service and the local port it listens on. */
export type ProxyTarget = {
  /** Name of the Compose service. */
  service: string;
  /** Port published on 127.0.0.1. */
  port: number;
  /** `Strict-Transport-Security` of its responses over the plain HTTP of the test, `null` when it sends none. */
  strictTransportSecurity: string | null;
};

/** Proxies the smoke test goes through. */
export const PROXIES: readonly ProxyTarget[] = [
  {
    service: "caddy",
    port: 8081,
    strictTransportSecurity: HSTS,
  },
  {
    service: "nginx",
    port: 8082,
    strictTransportSecurity: HSTS,
  },
  {
    service: "traefik",
    port: 8083,
    // Traefik adds it to the responses it serves over TLS only.
    strictTransportSecurity: null,
  },
];

/** Domain of the proxy examples, sent as the `Host` header so each proxy routes the request as in production. */
export const PUBLIC_HOST = "spendid.example.com";

/** Compose file that starts the three proxies in front of the spike server. */
export const COMPOSE_FILE = "docker/compose.sse-proxy.yaml";

/** Time a stream stays silent apart from its heartbeats, longer than the 60 s default timeouts of the proxies. */
export const HOLD_MS = 70_000;

/** Longest delay accepted between the emission of a signal and its reception through a proxy. */
export const SIGNAL_DEADLINE_MS = 2000;

/** Longest wait for a proxy to forward requests, or for a stream to come back after a cut. */
export const READY_DEADLINE_MS = 30_000;
