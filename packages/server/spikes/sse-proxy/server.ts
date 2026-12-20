import type { Server } from "bun";
import { IDLE_TIMEOUT_SECONDS } from "../../src/server";
import { SSE_HEARTBEAT_MS } from "../../src/services/events/sse";
import { createEventsApp } from "./app";
import { SERVER_PORT } from "./config";

/**
 * Serves the spike application on all interfaces, so that the proxies in Docker reach it through the host gateway.
 *
 * @returns The running server; `stop(true)` cuts every open stream.
 */
export function serveEvents(): Server<undefined> {
  return Bun.serve({
    port: SERVER_PORT,
    hostname: "0.0.0.0",
    idleTimeout: IDLE_TIMEOUT_SECONDS,
    fetch: createEventsApp({ heartbeatMs: SSE_HEARTBEAT_MS }).fetch,
  });
}
