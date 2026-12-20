import { healthSchema } from "../models/health";
import { getHealth } from "../services/server/health";
import { createRouter } from "../utils/router";
import { defineRoute } from "./route-policy";

export const HEALTH_PATH = "/health";

const healthRoute = defineRoute(
  { access: "public" },
  {
    method: "get",
    path: HEALTH_PATH,
    responses: {
      200: { description: "The process is alive.", content: { "application/json": { schema: healthSchema } } },
    },
  },
);

export const healthRouter = createRouter().openapi(healthRoute, function handleHealth(c) {
  return c.json(getHealth(), 200);
});
