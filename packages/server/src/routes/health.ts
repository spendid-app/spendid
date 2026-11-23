import { createRoute } from "@hono/zod-openapi";
import { healthSchema } from "../models/health";
import { getHealth } from "../services/health";
import { createRouter } from "../utils/router";

/** Path of the liveness route, used by the container `HEALTHCHECK`. */
export const HEALTH_PATH = "/health";

const healthRoute = createRoute({
  method: "get",
  path: HEALTH_PATH,
  responses: {
    200: {
      description: "The process is alive.",
      content: { "application/json": { schema: healthSchema } },
    },
  },
});

/** Liveness route, outside the versioned API. */
export const healthRouter = createRouter().openapi(healthRoute, function handleHealth(c) {
  return c.json(getHealth(), 200);
});
