import type { MiddlewareHandler } from "hono";
import { createMiddleware } from "hono/factory";
import { ApiError } from "../utils/errors";

/** Header in which a client names its platform and version, as `<platform>/<major>.<minor>.<patch>`. */
export const CLIENT_HEADER = "x-spendid-client";

const CLIENT_HEADER_PATTERN = /^[a-z]+\/(?<version>\d+\.\d+\.\d+)$/;

/** Paths of the synchronization routes, relative to the versioned API, whose clients must be recent enough. */
export const VERSIONED_CLIENT_PATHS: readonly string[] = [
  "/groups/:groupId/snapshot",
  "/groups/:groupId/changes",
  "/groups/:groupId/mutations",
];

function clientVersion(header: string): string {
  const version = CLIENT_HEADER_PATTERN.exec(header)?.groups?.["version"];

  if (version === undefined) {
    throw new ApiError("invalid_request", `The ${CLIENT_HEADER} header must look like android/1.4.0.`);
  }

  return version;
}

/**
 * Refuses a client older than the minimum version, so that it asks its user to update without losing its outbox.
 *
 * A request without the header passes: the web client, API tools and scripts do not send it.
 *
 * @param minVersion - Oldest accepted version (`major.minor.patch`); every version passes when it is undefined.
 * @returns The middleware, which throws `client_too_old` for an older version and `invalid_request` for a header
 * that does not look like `android/1.4.0`.
 */
export function requireClientVersion(minVersion: string | undefined): MiddlewareHandler {
  return createMiddleware(async function checkClientVersion(c, next): Promise<void> {
    const header = c.req.header(CLIENT_HEADER);

    if (header !== undefined) {
      const version = clientVersion(header);

      if (minVersion !== undefined && Bun.semver.order(version, minVersion) < 0) {
        throw new ApiError(
          "client_too_old",
          `This version of the app is too old: update it to ${minVersion} or later.`,
        );
      }
    }

    await next();
  });
}
