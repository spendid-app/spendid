import type { OpenAPIHono } from "@hono/zod-openapi";
import { requireMetricsToken } from "../middlewares/metrics-token";
import { readMetrics } from "../services/metrics";
import type { MetricsDependencies } from "../services/metrics";
import { PROMETHEUS_CONTENT_TYPE } from "../utils/prometheus";
import { createRouter } from "../utils/router";

/** Path of the Prometheus metrics, served only when `METRICS_TOKEN` is set. */
export const METRICS_PATH = "/metrics";

/** What the metrics route needs: what the metrics read, and the token that protects them. */
export type MetricsRouteDependencies = MetricsDependencies & {
  /** Bearer token a scraper sends, `METRICS_TOKEN`. */
  readonly token: string;
};

/**
 * Creates the route of the metrics, outside the versioned API and its OpenAPI document.
 *
 * @param dependencies - What the metrics read and the token that protects them.
 */
export function createMetricsRouter(dependencies: MetricsRouteDependencies): OpenAPIHono {
  const router = createRouter();

  router.get(METRICS_PATH, requireMetricsToken(dependencies.token), async function handleMetrics(c): Promise<Response> {
    return c.body(await readMetrics(dependencies), 200, {
      "content-type": PROMETHEUS_CONTENT_TYPE,
      "cache-control": "no-store",
    });
  });

  return router;
}
