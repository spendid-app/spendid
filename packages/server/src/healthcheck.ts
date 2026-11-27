import { HEALTH_PATH } from "./routes/health";
import { configureLogging, createLogger } from "./utils/logger";
import { readVars } from "./utils/vars";

const log = createLogger("health");

/** Host the health check calls: the loopback of the container, where the server listens on every interface. */
const HEALTH_CHECK_HOST = "127.0.0.1";

/** Sends a GET request to a URL, as `fetch` or `app.request` do. */
export type Fetcher = (url: string) => Promise<Response>;

/**
 * Builds the URL of the liveness route of the local server.
 *
 * @param port - Port the server listens on.
 * @returns The URL of the liveness route.
 */
export function healthCheckUrl(port: number): string {
  return `http://${HEALTH_CHECK_HOST}:${port}${HEALTH_PATH}`;
}

/**
 * Tells whether the server answers its liveness route with a success status.
 *
 * A failed request or an error status is logged, and the container runtime keeps the output of the health check.
 *
 * @param url - URL of the liveness route.
 * @param fetcher - Function that sends the request, `fetch` by default.
 * @returns `true` when the route answers with a 2xx status.
 */
export async function isHealthy(url: string, fetcher: Fetcher = fetch): Promise<boolean> {
  try {
    const response = await fetcher(url);

    if (!response.ok) {
      log.warning(`The liveness route answered with the status ${response.status}.`);
    }

    return response.ok;
  } catch (error) {
    log.error("The liveness route could not be reached.", error);

    return false;
  }
}

if (import.meta.main) {
  const vars = readVars();

  configureLogging(vars.LOG_LEVEL);

  const healthy = await isHealthy(healthCheckUrl(vars.PORT));

  process.exit(healthy ? 0 : 1);
}
