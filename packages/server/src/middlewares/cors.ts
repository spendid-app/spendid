import type { MiddlewareHandler } from "hono";
import { cors } from "hono/cors";
import { RETAINED_304_HEADERS } from "hono/etag";
import { createMiddleware } from "hono/factory";

/** Response headers that a web client on another origin reads, besides those a browser always lets it read. */
const EXPOSED_HEADERS: readonly string[] = ["content-disposition", "etag", "retry-after", "set-auth-token"];

/** Seconds a browser keeps the answer of a preflight before it asks again. */
const PREFLIGHT_MAX_AGE_SECONDS = 600;

/** Headers a 304 of the `etag` middleware keeps: its own, and those without which a browser hides it from a page. */
export const RETAINED_304_HEADERS_WITH_CORS: string[] = [
  ...RETAINED_304_HEADERS,
  "access-control-allow-origin",
  "access-control-allow-credentials",
  "access-control-expose-headers",
];

/**
 * Lets the web clients of the allowed origins call the server from a browser, with the session cookie.
 *
 * Their preflights are answered at once, before any session check, with every header they ask for. A request from any
 * other origin gets no CORS header, so a browser keeps the response from the page that sent it.
 *
 * @param allowedOrigins - Origins of the instance and of its web clients, such as `https://spendid.example.com`.
 * @returns The middleware, to install before anything that may answer a request.
 */
export function allowWebOrigins(allowedOrigins: readonly string[]): MiddlewareHandler {
  const allowed: ReadonlySet<string> = new Set(allowedOrigins);
  // Hono's middleware sends some CORS headers to every origin, so it only ever sees the allowed ones.
  const answerAllowedOrigin = cors({
    origin: [...allowed],
    credentials: true,
    exposeHeaders: [...EXPOSED_HEADERS],
    maxAge: PREFLIGHT_MAX_AGE_SECONDS,
  });

  return createMiddleware(async function answerCors(c, next): Promise<Response | void> {
    if (allowed.has(c.req.header("origin") ?? "")) {
      return await answerAllowedOrigin(c, next);
    }

    await next();
    // Written on the response itself: `c.header` would rebuild it around a stream of its body.
    c.res.headers.append("vary", "Origin");
    // better-auth's bearer plugin names the headers to expose whatever the origin.
    c.res.headers.delete("access-control-expose-headers");

    return undefined;
  });
}
