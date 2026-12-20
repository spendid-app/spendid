import { randomBytes } from "node:crypto";

/** Random bytes of an invitation token: 128 bits. */
const JOIN_TOKEN_BYTES = 16;

/**
 * Draws the token of a new invitation link.
 *
 * @returns 128 random bits, in base64url so that the token fits in a path without escaping.
 */
export function newJoinToken(): string {
  return randomBytes(JOIN_TOKEN_BYTES).toString("base64url");
}
