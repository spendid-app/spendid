import type { ServerLimits } from "@spendid/shared";
import { largestBodyLimit } from "./body-limits";
import { SSE_HEARTBEAT_MS } from "./utils/sse";
import { MS_PER_SECOND } from "./utils/time";

/**
 * Seconds a connection may stay silent before Bun closes it.
 *
 * Bun closes a connection after 10 s without a byte by default, which would cut every SSE stream between two
 * heartbeats.
 */
const IDLE_TIMEOUT_SECONDS = 60;

if (IDLE_TIMEOUT_SECONDS * MS_PER_SECOND <= SSE_HEARTBEAT_MS) {
  throw new Error("The idle timeout of the server must be longer than the SSE heartbeat interval.");
}

/** Answers an HTTP request, as the `fetch` of a Hono application does. */
export type FetchHandler = (request: Request) => Response | Promise<Response>;

/** Options given to `Bun.serve`. */
export type ServeOptions = {
  readonly port: number;
  /** Seconds a silent connection stays open. */
  readonly idleTimeout: number;
  /** Largest body that Bun reads, in bytes, beyond which it answers 413 before any route. */
  readonly maxRequestBodySize: number;
  readonly fetch: FetchHandler;
};

/**
 * Builds the options of `Bun.serve` for the application.
 *
 * @param port - Port to listen on, on every interface.
 * @param fetch - Handler of the requests.
 * @param limits - Limits of the instance, on which the largest body of a route depends.
 * @returns The options, with an idle timeout that keeps SSE streams open between two heartbeats, and a body limit of
 *   the largest body that a route accepts, in place of the 128 MiB of Bun.
 */
export function serveOptions(port: number, fetch: FetchHandler, limits: ServerLimits): ServeOptions {
  return {
    port,
    idleTimeout: IDLE_TIMEOUT_SECONDS,
    maxRequestBodySize: largestBodyLimit(limits),
    fetch,
  };
}
