import { HEALTH_PATH } from "./routes/health";
import { logError } from "./utils/logger";
import { readVars } from "./utils/vars";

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
 * A failed request or an error status is logged on the standard error output, which the container runtime keeps.
 *
 * @param url - URL of the liveness route.
 * @param fetcher - Function that sends the request, `fetch` by default.
 * @returns `true` when the route answers with a 2xx status.
 */
export async function isHealthy(url: string, fetcher: Fetcher = fetch): Promise<boolean> {
  try {
    const response = await fetcher(url);

    if (!response.ok) {
      process.stderr.write(`The liveness route answered with the status ${response.status}.\n`);
    }

    return response.ok;
  } catch (error) {
    logError("The liveness route could not be reached.", error);

    return false;
  }
}

if (import.meta.main) {
  const healthy = await isHealthy(healthCheckUrl(readVars().PORT));

  process.exit(healthy ? 0 : 1);
}
