import type { OpenAPIHono } from "@hono/zod-openapi";
import { READY_STATUS, UNAVAILABLE_STATUS, readinessSchema } from "../models/readiness";
import { isReady } from "../services/readiness";
import type { ReadinessDependencies } from "../services/readiness";
import { createRouter } from "../utils/router";
import { NO_STORE_HEADERS } from "./response-headers";
import { defineRoute } from "./route-policy";

/** Path of the readiness route, which a load balancer or an orchestrator polls. */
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

/**
 * Creates the readiness route, outside the versioned API.
 *
 * @param dependencies - Database to check.
 */
export function createReadinessRouter(dependencies: ReadinessDependencies): OpenAPIHono {
  return createRouter().openapi(readinessRoute, async function handleReadiness(c) {
    if (await isReady(dependencies)) {
      return c.json({ status: READY_STATUS }, 200, NO_STORE_HEADERS);
    }

    return c.json({ status: UNAVAILABLE_STATUS }, 503, NO_STORE_HEADERS);
  });
}
