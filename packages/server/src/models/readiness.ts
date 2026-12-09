import { z } from "@hono/zod-openapi";

export const READY_STATUS = "ready";

export const UNAVAILABLE_STATUS = "unavailable";

export const readinessSchema = z
  .object({
    status: z.enum([READY_STATUS, UNAVAILABLE_STATUS]),
  })
  .openapi("Readiness");
