import type { OpenAPIHono } from "@hono/zod-openapi";
import { READY_STATUS, UNAVAILABLE_STATUS, readinessSchema } from "../models/readiness";
import { isReady } from "../services/server/readiness";
import type { ReadinessDependencies } from "../services/server/readiness";
import { createRouter } from "../utils/router";
import { NO_STORE_HEADERS } from "./response-headers";
import { defineRoute } from "./route-policy";

export const READY_PATH = "/ready";

const readinessRoute = defineRoute(
  { access: "public" },
  {
    method: "get",
    path: READY_PATH,
    responses: {
      200: {
        description: "The database answers and has every migration of the code applied.",
        content: { "application/json": { schema: readinessSchema } },
      },
      503: {
        description: "The server cannot serve requests; the cause is in its logs.",
        content: { "application/json": { schema: readinessSchema } },
      },
    },
  },
);

export function createReadinessRouter(dependencies: ReadinessDependencies): OpenAPIHono {
  return createRouter().openapi(readinessRoute, async function handleReadiness(c) {
    if (await isReady(dependencies)) {
      return c.json({ status: READY_STATUS }, 200, NO_STORE_HEADERS);
    }

    return c.json({ status: UNAVAILABLE_STATUS }, 503, NO_STORE_HEADERS);
  });
}
