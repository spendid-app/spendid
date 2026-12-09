import type { OpenAPIHono } from "@hono/zod-openapi";
import { BYTES_PER_MIB } from "@spendid/shared";
import type { Context, MiddlewareHandler } from "hono";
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
type BodyLimitEnv = {
  Variables: {
    bodyLimit?: number;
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
 * Each request gets the limit that the resolver gives it, or {@link DEFAULT_BODY_LIMIT_BYTES}, so
 * that a new route is limited without asking for it. A body that declares its
 * length beyond the limit is refused without reading a byte of it. A body sent in chunks up to the default limit is
 * read and counted up to the limit, and refused beyond it; above the default limit, the count waits for
 * {@link limitRaisedBodies}, behind the checks of the sender, so that an anonymous request never makes the server
 * hold the largest body. Beyond its limit, a request gets 413 `payload_too_large`.
 *
 * @param app - Application to limit, before any of its routes or middlewares that read a body.
 * @param limitOf - Gives the limit of a request whose route sets its own, `undefined` for the others. It runs on every
 *   request, once the routes of the application are mounted.
 */
export function useBodyLimits(app: OpenAPIHono, limitOf: BodyLimitResolver): void {
  app.use("*", limitBodyTo(limitOf));
}

/**
 * Counts a body sent in chunks to a route whose limit is above the default, once its sender passed the checks.
 *
 * It runs behind {@link useBodyLimits}, which only checked the declared length of such a body, and behind the session
 * check and the rate limits in front of the route.
 */
export const limitRaisedBodies = createMiddleware<BodyLimitEnv>(
  async function limitRaisedBody(c, next): Promise<Response | void> {
    const maxBytes = c.var.bodyLimit;

    if (maxBytes === undefined || maxBytes <= DEFAULT_BODY_LIMIT_BYTES) {
      await next();

      return;
    }

    return await bodyLimiterOf(maxBytes)(c, next);
  },
);
