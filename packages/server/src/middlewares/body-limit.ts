import type { OpenAPIHono } from "@hono/zod-openapi";
import { BYTES_PER_MIB } from "@spendid/shared";
import type { MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { createMiddleware } from "hono/factory";

/**
 * Largest body of a request, in bytes, on a route that sets no limit of its own: 1 MiB.
 *
 * It is far above any JSON body of the API but a batch of the outbox, an import of a group and an upload, which set
 * their own limits.
 */
export const DEFAULT_BODY_LIMIT_BYTES = BYTES_PER_MIB;

/** Limit of the body of the requests of one route, other than {@link DEFAULT_BODY_LIMIT_BYTES}. */
export type BodyLimitRule = {
  /** Method of the route, in capitals. */
  readonly method: string;
  /** Path of the route from the root of the application, in the syntax of Hono (`:groupId`). */
  readonly path: string;
  /** Largest body, in bytes. */
  readonly maxBytes: number;
};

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

function chooseBodyLimit(maxBytes: number): MiddlewareHandler<BodyLimitEnv> {
  return createMiddleware<BodyLimitEnv>(async function setBodyLimit(c, next): Promise<void> {
    c.set("bodyLimit", maxBytes);
    await next();
  });
}

const limitBody = createMiddleware<BodyLimitEnv>(async function limitBody(c, next): Promise<Response | void> {
  const maxBytes = c.var.bodyLimit ?? DEFAULT_BODY_LIMIT_BYTES;

  if (maxBytes > DEFAULT_BODY_LIMIT_BYTES && !declaresLength(c.req.raw)) {
    await next();

    return;
  }

  return await bodyLimit({ maxSize: maxBytes })(c, next);
});

/**
 * Limits the body of every request of an application, in front of every route registered after it.
 *
 * Each request gets the limit of the rule that matches its method and path, or {@link DEFAULT_BODY_LIMIT_BYTES}, so
 * that a new route is limited without asking for it. A body that declares its
 * length beyond the limit is refused without reading a byte of it. A body sent in chunks up to the default limit is
 * read and counted up to the limit, and refused beyond it; above the default limit, the count waits for
 * {@link limitRaisedBodies}, behind the checks of the sender, so that an anonymous request never makes the server
 * hold the largest body. Beyond its limit, a request gets 413 `payload_too_large`.
 *
 * @param app - Application to limit, before any of its routes or middlewares that read a body.
 * @param rules - Routes whose limit is not the default, for the limits of the instance; no two of them match the same
 *   request.
 */
export function useBodyLimits(app: OpenAPIHono, rules: readonly BodyLimitRule[]): void {
  for (const rule of rules) {
    app.on(rule.method, rule.path, chooseBodyLimit(rule.maxBytes));
  }

  app.use("*", limitBody);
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

    return await bodyLimit({ maxSize: maxBytes })(c, next);
  },
);
