import { HEALTH_STATUS_OK, type Health } from "../models/health";

/**
 * Reports that the process is alive. Database checks belong to `/ready`, not here.
 *
 * @returns The health status.
 */
export function getHealth(): Health {
  return { status: HEALTH_STATUS_OK };
}
