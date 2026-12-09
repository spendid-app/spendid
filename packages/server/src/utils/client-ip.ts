import type { Context } from "hono";
import { getConnInfo } from "hono/bun";

/** Address given to a request whose client is unknown, such as one made through `app.request` in a test. */
export const UNKNOWN_CLIENT_IP = "unknown";

/** Header that a trusted reverse proxy fills with the address of the client. */
export const FORWARDED_FOR_HEADER = "x-forwarded-for";

/** Last address of `X-Forwarded-For`: the one the trusted proxy saw, which the client cannot forge. */
function lastForwardedAddress(header: string | undefined): string | undefined {
  return header
    ?.split(",")
    .map((address) => address.trim())
    .findLast((address) => address !== "");
}

function socketAddress(c: Context): string | undefined {
  try {
    return getConnInfo(c).remote.address;
  } catch (error) {
    if (error instanceof TypeError) {
      return undefined;
    }

    throw error;
  }
}

/**
 * Reads the address of the client of a request.
 *
 * Behind a trusted reverse proxy (`TRUST_PROXY`), it is the last address of `X-Forwarded-For`; otherwise, or
 * without that header, the address of the connection.
 *
 * @param trustProxy - Whether `X-Forwarded-For` comes from a trusted reverse proxy.
 * @returns The address, or {@link UNKNOWN_CLIENT_IP} when the request came through no connection.
 */
export function clientIp(c: Context, trustProxy: boolean): string {
  const forwarded = trustProxy ? lastForwardedAddress(c.req.header(FORWARDED_FOR_HEADER)) : undefined;

  return forwarded ?? socketAddress(c) ?? UNKNOWN_CLIENT_IP;
}
