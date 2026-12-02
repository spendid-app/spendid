import type { MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";

/**
 * Bytes a multipart body may hold beyond its file: the boundaries and the headers of its part.
 *
 * The file itself is checked against its own limit once the body is read, so that a file of exactly the limit passes.
 */
const MULTIPART_OVERHEAD_BYTES = 16 * 1024;

/**
 * Refuses an upload whose body is larger than its file may be, before the body is read into memory.
 *
 * @param maxFileBytes - Largest file the route accepts.
 * @returns The middleware, which answers 413 `payload_too_large` beyond the limit and its multipart overhead.
 */
export function limitUpload(maxFileBytes: number): MiddlewareHandler {
  return bodyLimit({ maxSize: maxFileBytes + MULTIPART_OVERHEAD_BYTES });
}
