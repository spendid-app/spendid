import type { OpenAPIHono } from "@hono/zod-openapi";
import { BYTES_PER_MIB } from "@spendid/shared";
import type { Context, MiddlewareHandler, Next } from "hono";
import { bodyLimit } from "hono/body-limit";
import { createMiddleware } from "hono/factory";

/**
 * Largest body of a request, in bytes, on a route that sets no limit of its own: 1 MiB.
 *
 * It is far above any JSON body of the API but a batch of the outbox, an import of a group and an upload, which set
 * their own limits.
 */
export const DEFAULT_BODY_LIMIT_BYTES = BYTES_PER_MIB;

/** Gives the limit of the body of a request, in bytes, or `undefined` when its route sets none of its own. */
export type BodyLimitResolver = (c: Context) => number | undefined;

/** Hono environment of a request whose route sets its own body limit, in `c.var.bodyLimit`. */
export type BodyLimitEnv = {
  Variables: {
    bodyLimit?: number | undefined;
  };
};

/**
 * Says whether a request declares the length of its body, which a body limit then checks without reading a byte.
 *
 * It is the same test as the body limit of Hono's: a body sent in chunks has no length until it is read.
 */
function declaresLength(request: Request): boolean {
  const { headers } = request;

  return headers.has("content-length") && !headers.has("transfer-encoding");
}

const bodyLimiters = new Map<number, MiddlewareHandler>();

/** Gives the check of Hono for a size, built once: a request only has a few sizes to pick from. */
function bodyLimiterOf(maxSize: number): MiddlewareHandler {
  let limiter = bodyLimiters.get(maxSize);

  if (limiter === undefined) {
    limiter = bodyLimit({ maxSize });
    bodyLimiters.set(maxSize, limiter);
  }

  return limiter;
}

function limitBodyTo(limitOf: BodyLimitResolver): MiddlewareHandler<BodyLimitEnv> {
  return createMiddleware<BodyLimitEnv>(async function limitBody(c, next): Promise<Response | void> {
    const maxBytes = limitOf(c) ?? DEFAULT_BODY_LIMIT_BYTES;

    c.set("bodyLimit", maxBytes);

    if (maxBytes > DEFAULT_BODY_LIMIT_BYTES && !declaresLength(c.req.raw)) {
      await next();

      return;
    }

    return await bodyLimiterOf(maxBytes)(c, next);
  });
}

/**
 * Limits the body of every request of an application, in front of every route registered after it.
 *
 * A request gets the limit that the resolver gives it, or {@link DEFAULT_BODY_LIMIT_BYTES}, so that a new route is
 * limited without asking for it. Beyond its limit it gets 413 `payload_too_large`.
 *
 * A body that declares its length beyond the limit is refused without reading a byte. A body sent in chunks is read
 * and counted up to the default limit; above it, the count waits for {@link limitRaisedBodies}, behind the checks of
 * the sender, so that an anonymous request never makes the server hold the largest body.
 *
 * @param app - Application to limit, before any of its routes or middlewares that read a body.
 * @param limitOf - Resolves the limit once the routes of the application are mounted, on every request.
 */
export function useBodyLimits(app: OpenAPIHono, limitOf: BodyLimitResolver): void {
  app.use("*", limitBodyTo(limitOf));
}

/**
 * Counts a body sent in chunks to a route whose limit is above the default.
 *
 * @param maxBytes - Limit of the route, which {@link useBodyLimits} set on the request.
 * @param next - Run once the body is counted, or at once when the first check already bounded it.
 * @throws {HTTPException} 413 for a body beyond the limit.
 */
export async function countRaisedBody(c: Context, maxBytes: number | undefined, next: Next): Promise<Response | void> {
  if (maxBytes === undefined || maxBytes <= DEFAULT_BODY_LIMIT_BYTES) {
    await next();

    return;
  }

  return await bodyLimiterOf(maxBytes)(c, next);
}

/**
 * Counts a body sent in chunks to a route whose limit is above the default, once its sender passed the checks.
 *
 * It runs behind {@link useBodyLimits}, which only checked the declared length of such a body, and behind the session
 * check and the rate limits in front of the route.
 */
export const limitRaisedBodies = createMiddleware<BodyLimitEnv>(
  async function limitRaisedBody(c, next): Promise<Response | void> {
    return await countRaisedBody(c, c.var.bodyLimit, next);
  },
);
