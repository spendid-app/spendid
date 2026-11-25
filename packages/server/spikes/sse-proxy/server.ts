import type { Server } from "bun";
import { createEventsApp } from "./app";
import { HEARTBEAT_MS, IDLE_TIMEOUT_S, SERVER_PORT } from "./config";

/**
 * Serves the spike application on all interfaces, so that the proxies in Docker reach it through the host gateway.
 *
 * @returns The running server; `stop(true)` cuts every open stream.
 */
export function serveEvents(): Server<undefined> {
  return Bun.serve({
    port: SERVER_PORT,
    hostname: "0.0.0.0",
    idleTimeout: IDLE_TIMEOUT_S,
    fetch: createEventsApp({ heartbeatMs: HEARTBEAT_MS }).fetch,
  });
}
