import { Hono } from "hono";
import type { Context } from "hono";
import { streamSSE, type SSEStreamingApi } from "hono/streaming";
import { sendSecurityHeaders } from "../../src/middlewares/security-headers";
import {
  EVENTS_PATH,
  GROUP_CHANGED_EVENT,
  HEALTH_PATH,
  PRIVATE_PATHS,
  HEARTBEAT_COMMENT,
  READY_EVENT,
  RETRY_MS,
  SIGNAL_PATH,
} from "./config";

/** Options of the spike application. */
export type EventsAppOptions = {
  /** Interval between two heartbeats, in milliseconds. */
  heartbeatMs: number;
};

/** Signal announcing that a group moved to a new log number. */
type GroupChanged = {
  /** Identifier of the group. */
  groupId: string;
  /** Log number the group reached. */
  seq: number;
};

/** Open streams, by user: each device of a user holds one stream. */
type Registry = Map<string, Set<SSEStreamingApi>>;

/**
 * Adds a stream to the registry and returns the function that removes it.
 *
 * @param userId - Owner of the stream.
 */
function register(registry: Registry, userId: string, stream: SSEStreamingApi): () => void {
  const streams = registry.get(userId) ?? new Set<SSEStreamingApi>();

  streams.add(stream);
  registry.set(userId, streams);

  return function unregister(): void {
    streams.delete(stream);

    if (streams.size === 0) {
      registry.delete(userId);
    }
  };
}

/**
 * Keeps a stream open: writes a heartbeat comment at each interval until the client goes away.
 *
 * @param heartbeatMs - Interval between two heartbeats.
 * @returns A promise settled when the client goes away.
 */
function keepAlive(stream: SSEStreamingApi, heartbeatMs: number): Promise<void> {
  const { promise, resolve } = Promise.withResolvers<void>();
  const timer = setInterval(() => {
    void stream.write(`: ${HEARTBEAT_COMMENT}\n\n`);
  }, heartbeatMs);

  stream.onAbort(() => {
    clearInterval(timer);
    resolve();
  });

  return promise;
}

/**
 * Builds the spike application: one SSE stream per user and a route that signals a user.
 *
 * Every response carries the security headers of the server, for the proxies to forward.
 * The stream starts with a `retry` field and a `ready` event, so headers and a first byte cross the proxy at once.
 * The `X-Accel-Buffering: no` header turns nginx buffering off for this response even when the proxy keeps it on.
 *
 * @param options - Heartbeat interval.
 */
export function createEventsApp(options: EventsAppOptions): Hono {
  const registry: Registry = new Map();
  const app = new Hono();
  let seq = 0;

  app.use("*", sendSecurityHeaders);

  app.get(HEALTH_PATH, function handleHealth(c: Context): Response {
    return c.json({ status: "ok" });
  });

  for (const path of PRIVATE_PATHS) {
    app.get(path, function handlePrivate(c: Context): Response {
      return c.text("This route must not cross the proxy.");
    });
  }

  app.get(EVENTS_PATH, function handleEvents(c: Context): Response | Promise<Response> {
    const userId = c.req.query("user");

    if (!userId) {
      return c.json({ error: "The user query parameter is required." }, 400);
    }

    c.header("X-Accel-Buffering", "no");

    return streamSSE(c, async function stream(sse: SSEStreamingApi): Promise<void> {
      const unregister = register(registry, userId, sse);

      try {
        await sse.writeSSE({
          event: READY_EVENT,
          data: userId,
          retry: RETRY_MS,
        });
        await keepAlive(sse, options.heartbeatMs);
      } finally {
        unregister();
      }
    });
  });

  app.post(SIGNAL_PATH, async function handleSignal(c: Context): Promise<Response> {
    const userId = c.req.query("user");
    const groupId = c.req.query("group");

    if (!userId || !groupId) {
      return c.json({ error: "The user and group query parameters are required." }, 400);
    }

    seq += 1;

    const streams = [...(registry.get(userId) ?? [])];
    const signal: GroupChanged = {
      groupId,
      seq,
    };

    await Promise.all(
      streams.map(function send(sse: SSEStreamingApi): Promise<void> {
        return sse.writeSSE({
          event: GROUP_CHANGED_EVENT,
          data: JSON.stringify(signal),
        });
      }),
    );

    return c.json({ delivered: streams.length });
  });

  return app;
}
