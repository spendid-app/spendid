import { BYTES_PER_MIB } from "@spendid/shared";
import { maxGroupImportBytes } from "./models/group-import-size";
import type { ImportSizeLimits } from "./models/group-import-size";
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

/**
 * Largest body that Bun reads when it is given no limit: 128 MiB.
 *
 * A route without a limit of its own reads up to it, and the import of a group raises it when its limit is larger.
 */
const BUN_DEFAULT_MAX_BODY_BYTES = 128 * BYTES_PER_MIB;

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
 * @param limits - Limits of the instance, from which the largest import of a group follows.
 * @returns The options, with an idle timeout that keeps SSE streams open between two heartbeats, and a body limit
 *   that lets through the largest import of a group, never below the default of Bun.
 */
export function serveOptions(port: number, fetch: FetchHandler, limits: ImportSizeLimits): ServeOptions {
  return {
    port,
    idleTimeout: IDLE_TIMEOUT_SECONDS,
    maxRequestBodySize: Math.max(BUN_DEFAULT_MAX_BODY_BYTES, maxGroupImportBytes(limits)),
    fetch,
  };
}
