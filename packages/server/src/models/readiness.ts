import { z } from "@hono/zod-openapi";

/** Status reported by `GET /ready` when the server can serve requests. */
export const READY_STATUS = "ready";

/** Status reported by `GET /ready` when it cannot, whatever the cause. */
export const UNAVAILABLE_STATUS = "unavailable";

/** Response body of `GET /ready`. */
export const readinessSchema = z
  .object({
    status: z.enum([READY_STATUS, UNAVAILABLE_STATUS]),
  })
  .openapi("Readiness");
