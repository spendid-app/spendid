import type { MiddlewareHandler } from "hono";
import { createMiddleware } from "hono/factory";
import type { KnownValues } from "../models/client-version";
import { knownValuesOf } from "../services/sync/client-compatibility";
import type { RoutePolicyReader } from "../routes/route-policy";
import { ApiError } from "../utils/errors";

/** Header in which a client names its platform and version, as `<platform>/<major>.<minor>.<patch>`. */
export const CLIENT_HEADER = "x-spendid-client";

const CLIENT_HEADER_PATTERN = /^[a-z]+\/(?<version>\d+\.\d+\.\d+)$/;

/** Variables of a synchronization route: what the app that calls it knows. */
export type ClientEnv = {
  Variables: {
    /** Values that the version of `x-spendid-client` knows, every value without the header. */
    knownValues: KnownValues;
  };
};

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
 * Only the routes whose policy is `versioned` are checked. A request without the header passes: the web client, API
 * tools and scripts do not send it.
 *
 * @param minVersion - Oldest accepted version (`major.minor.patch`); every version passes when it is undefined.
 * @param policyOf - Reads the policy of the route that a request matched.
 * @returns The middleware, which sets `c.var.knownValues` for the route to answer only what that version knows, and
 * throws `client_too_old` for an older version and `invalid_request` for a header that does not look like
 * `android/1.4.0`.
 */
export function requireClientVersion(
  minVersion: string | undefined,
  policyOf: RoutePolicyReader,
): MiddlewareHandler<ClientEnv> {
  return createMiddleware<ClientEnv>(async function checkClientVersion(c, next): Promise<void> {
    if (policyOf(c)?.versioned !== true) {
      await next();

      return;
    }

    const header = c.req.header(CLIENT_HEADER);
    const version = header === undefined ? undefined : clientVersion(header);

    if (version !== undefined && minVersion !== undefined && Bun.semver.order(version, minVersion) < 0) {
      throw new ApiError("client_too_old", `This version of the app is too old: update it to ${minVersion} or later.`);
    }

    c.set("knownValues", knownValuesOf(version));
    await next();
  });
}
