import { timingSafeEqual } from "node:crypto";

const SECRET_DIGEST = "sha256";

function digest(value: string): Buffer {
  return new Bun.CryptoHasher(SECRET_DIGEST).update(value).digest();
}

/**
 * Tells whether a text sent by a client equals a secret of the server, in a time that reveals nothing of the secret.
 *
 * Both are hashed first, so that the comparison runs on digests of equal length whatever the length of each.
 *
 * @param given - Text sent by the client.
 * @param secret - Secret it must equal.
 */
export function matchesSecret(given: string, secret: string): boolean {
  return timingSafeEqual(digest(given), digest(secret));
}
