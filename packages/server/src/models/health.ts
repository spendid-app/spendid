import { z } from "@hono/zod-openapi";

/** Status reported by `GET /health` while the process is alive. */
export const HEALTH_STATUS_OK = "ok";

/** Response body of `GET /health`. */
export const healthSchema = z
  .object({
    status: z.literal(HEALTH_STATUS_OK),
  })
  .openapi("Health");

/** Response body of `GET /health`. */
export type Health = z.infer<typeof healthSchema>;
