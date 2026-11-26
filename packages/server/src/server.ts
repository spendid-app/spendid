import { SSE_HEARTBEAT_MS } from "./utils/sse";

/**
 * Seconds a connection may stay silent before Bun closes it.
 *
 * Bun closes a connection after 10 s without a byte by default, which would cut every SSE stream between two
 * heartbeats.
 */
const IDLE_TIMEOUT_SECONDS = 60;

const MS_PER_SECOND = 1000;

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
  readonly fetch: FetchHandler;
};

/**
 * Builds the options of `Bun.serve` for the application.
 *
 * @param port - Port to listen on, on every interface.
 * @param fetch - Handler of the requests.
 * @returns The options, with an idle timeout that keeps SSE streams open between two heartbeats.
 */
export function serveOptions(port: number, fetch: FetchHandler): ServeOptions {
  return {
    port,
    idleTimeout: IDLE_TIMEOUT_SECONDS,
    fetch,
  };
}
