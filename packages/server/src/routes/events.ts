import { z } from "@hono/zod-openapi";
import { API_TAGS } from "../utils/openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { streamSSE } from "hono/streaming";
import type { AccountEnv } from "../middlewares/session";
import { serveEventStream } from "../services/event-streams";
import type { EventStreamDependencies } from "../services/event-streams";
import { createRouter } from "../utils/router";
import { defineRoute } from "./route-policy";
import { GROUP_CHANGED_EVENT, READY_EVENT, SSE_EVICTED_RETRY_MS } from "../utils/sse";
import { MS_PER_SECOND } from "../utils/time";
import { DEFAULT_EVENT_STREAMS_PER_ACCOUNT } from "../utils/user-streams";
import { unauthenticatedResponse } from "./responses";

/** Path of the event stream of the signed-in account, relative to the versioned API. */
export const EVENTS_PATH = "/events";

const eventsRoute = defineRoute(
  { access: "account" },
  {
    method: "get",
    operationId: "openEvents",
    path: EVENTS_PATH,
    summary: "Open the event stream",
    description:
      'One server-sent events stream per user, multiplexing all their groups. Each event only says "group ' +
      'X is now at seq N" (a hint to synchronize). No replay: after a disconnection the client ' +
      "synchronizes all its groups. Heartbeat comment every 25 s. The stream ends when its session is revoked or " +
      `expires. An account holds a limited number of streams (${DEFAULT_EVENT_STREAMS_PER_ACCOUNT} by default): ` +
      "opening one more ends the oldest, " +
      `after a retry field of ${SSE_EVICTED_RETRY_MS / MS_PER_SECOND} s.`,
    tags: [API_TAGS.synchronization.name],
    responses: {
      200: {
        description:
          `Event stream: a ${READY_EVENT} event once open, then a ${GROUP_CHANGED_EVENT} event whose data is ` +
          "{ groupId, seq } each time a group of the account moves on, and a heartbeat comment in between.",
        content: { "text/event-stream": { schema: z.string() } },
      },
      401: unauthenticatedResponse,
    },
  },
);

/**
 * Creates the route of the event stream of the signed-in account.
 *
 * The `X-Accel-Buffering: no` header turns nginx buffering off for the stream even when the proxy keeps it on.
 *
 * @param dependencies - Registries of the open streams, interval of the heartbeats and check of the session.
 * @returns The router, to mount on the versioned API behind the session check.
 */
export function createEventsRouter(dependencies: EventStreamDependencies): OpenAPIHono<AccountEnv> {
  return createRouter<AccountEnv>().openapi(eventsRoute, function handleEvents(c) {
    const { userId, sessionId } = c.var.account;

    c.header("X-Accel-Buffering", "no");

    return streamSSE(c, async function stream(sse): Promise<void> {
      await serveEventStream(
        dependencies,
        {
          userId,
          sessionId,
        },
        sse,
      );
    });
  });
}
