import { normalizeIP } from "@better-auth/core/utils/ip";
import type { Context } from "hono";
import { getConnInfo } from "@hono/bun";

/** Address given to a request whose client is unknown, such as one made through `app.request` in a test. */
export const UNKNOWN_CLIENT_IP = "unknown";

/** Header that a trusted reverse proxy fills with the address of the client. */
export const FORWARDED_FOR_HEADER = "x-forwarded-for";

/** Bits of an IPv6 address that name its network: a host usually holds every address of a /64. */
const IPV6_NETWORK_BITS = 64;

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

/**
 * Reads what the rate limits count the client of a request under: its IPv4 address, or its IPv6 /64.
 *
 * @param trustProxy - Whether `X-Forwarded-For` comes from a trusted reverse proxy.
 * @returns The IPv4 address, also when mapped into IPv6, the first address of the /64, or {@link UNKNOWN_CLIENT_IP}.
 */
export function clientRateAddress(c: Context, trustProxy: boolean): string {
  return normalizeIP(clientIp(c, trustProxy), { ipv6Subnet: IPV6_NETWORK_BITS });
}
