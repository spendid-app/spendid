import { healthSchema } from "../models/health";
import { getHealth } from "../services/health";
import { createRouter } from "../utils/router";
import { defineRoute } from "./route-policy";

/** Path of the liveness route, used by the container `HEALTHCHECK`. */
export const HEALTH_PATH = "/health";

const healthRoute = defineRoute(
  { access: "public" },
  {
    method: "get",
    path: HEALTH_PATH,
    responses: {
      200: {
        description: "The process is alive.",
        content: { "application/json": { schema: healthSchema } },
      },
    },
  },
);

/** Liveness route, outside the versioned API. */
export const healthRouter = createRouter().openapi(healthRoute, function handleHealth(c) {
  return c.json(getHealth(), 200);
});
