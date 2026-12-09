import { z } from "@hono/zod-openapi";

export const HEALTH_STATUS_OK = "ok";

export const healthSchema = z
  .object({
    status: z.literal(HEALTH_STATUS_OK),
  })
  .openapi("Health");

export type Health = z.infer<typeof healthSchema>;
