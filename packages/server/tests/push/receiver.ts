/**
 * Browser side of Web Push, in WebCrypto, so that tests can check a request without a push service.
 */

/** Subject that the tests give as the VAPID contact of the server. */
export const TEST_VAPID_SUBJECT = "mailto:push-test@example.invalid";

/** Lifetime that a push service accepts at most for a VAPID token: 24 hours, in seconds. */
export const MAX_VAPID_TOKEN_LIFETIME = 24 * 60 * 60;

/** Size of the salt that starts an aes128gcm body. */
const SALT_LENGTH = 16;

/** Offset of the key length byte in an aes128gcm header: salt then 4-byte record size. */
const KEY_LENGTH_OFFSET = SALT_LENGTH + 4;

/** Delimiter that ends the plaintext of the last aes128gcm record. */
const LAST_RECORD_DELIMITER = 2;

/** P-256 ECDH algorithm of the subscription keys. */
const ECDH = {
  name: "ECDH",
  namedCurve: "P-256",
} as const;

/** Subscription created by a fake browser, with the private key that decrypts its messages. */
export type TestSubscription = {
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
  privateKey: CryptoKey;
};

/** Claims of a VAPID token. */
export type VapidClaims = {
  aud: string;
  exp: number;
  sub: string;
};

const encoder = new TextEncoder();

/**
 * Decodes base64url text.
 *
 * @param text - Base64url text, with or without padding.
 * @returns The decoded bytes.
 */
export function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  return new Uint8Array(Buffer.from(text, "base64url"));
}

/**
 * Concatenates byte arrays.
 *
 * @param parts - Arrays to join, in order.
 * @returns A new array holding every part.
 */
function concat(...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  return new Uint8Array(Buffer.concat(parts));
}

/**
 * Creates a subscription as a browser does: a P-256 key pair and a 16-byte authentication secret.
 *
 * @param endpoint - URL of the push service for this subscription.
 * @returns The public part to give to the sender and the private key to decrypt with.
 */
export async function createTestSubscription(endpoint: string): Promise<TestSubscription> {
  const pair = await crypto.subtle.generateKey(ECDH, true, ["deriveBits"]);
  const publicKey = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  const auth = crypto.getRandomValues(new Uint8Array(16));

  return {
    endpoint,
    keys: {
      p256dh: Buffer.from(publicKey).toString("base64url"),
      auth: Buffer.from(auth).toString("base64url"),
    },
    privateKey: pair.privateKey,
  };
}

/**
 * Derives bytes with HKDF-SHA-256 (extract then expand).
 *
 * @param salt - Salt of the extract step.
 * @param secret - Input keying material.
 * @param info - Context of the expand step.
 * @param length - Number of bytes to derive.
 * @returns The derived bytes.
 */
async function hkdf(
  salt: Uint8Array<ArrayBuffer>,
  secret: Uint8Array<ArrayBuffer>,
  info: Uint8Array<ArrayBuffer>,
  length: number,
): Promise<Uint8Array<ArrayBuffer>> {
  const key = await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt,
      info,
    },
    key,
    length * 8,
  );

  return new Uint8Array(bits);
}

/**
 * Decrypts a single-record aes128gcm body as the browser of the subscription does.
 *
 * @param subscription - Subscription the body was encrypted for.
 * @param body - Body of the push request.
 * @returns The plaintext of the message.
 */
export async function decryptPushBody(subscription: TestSubscription, body: Uint8Array): Promise<string> {
  const salt = new Uint8Array(body.subarray(0, SALT_LENGTH));
  const keyLength = body[KEY_LENGTH_OFFSET] ?? 0;
  const senderPublic = new Uint8Array(body.subarray(KEY_LENGTH_OFFSET + 1, KEY_LENGTH_OFFSET + 1 + keyLength));
  const ciphertext = new Uint8Array(body.subarray(KEY_LENGTH_OFFSET + 1 + keyLength));
  const receiverPublic = fromBase64Url(subscription.keys.p256dh);
  const senderKey = await crypto.subtle.importKey("raw", senderPublic, ECDH, false, []);
  const sharedSecret = new Uint8Array(
    await crypto.subtle.deriveBits(
      {
        name: "ECDH",
        public: senderKey,
      },
      subscription.privateKey,
      256,
    ),
  );
  const keyInfo = concat(encoder.encode("WebPush: info\0"), receiverPublic, senderPublic);
  const secret = await hkdf(fromBase64Url(subscription.keys.auth), sharedSecret, keyInfo, 32);
  const contentKey = await hkdf(salt, secret, encoder.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, secret, encoder.encode("Content-Encoding: nonce\0"), 12);
  const aesKey = await crypto.subtle.importKey("raw", contentKey, "AES-GCM", false, ["decrypt"]);
  const padded = new Uint8Array(
    await crypto.subtle.decrypt(
      {
        name: "AES-GCM",
        iv: nonce,
      },
      aesKey,
      ciphertext,
    ),
  );
  const end = padded.lastIndexOf(LAST_RECORD_DELIMITER);

  if (end === -1) {
    throw new Error("The decrypted record has no last-record delimiter.");
  }

  return new TextDecoder().decode(padded.subarray(0, end));
}

/**
 * Verifies the ES256 signature of a VAPID token and returns its claims.
 *
 * @param token - JWT of the `Authorization: vapid t=…` header.
 * @param publicKey - VAPID public key of the server, base64url.
 * @returns The claims of the token.
 */
export async function verifyVapidToken(token: string, publicKey: string): Promise<VapidClaims> {
  const [header = "", claims = "", signature = ""] = token.split(".");
  const key = await crypto.subtle.importKey(
    "raw",
    fromBase64Url(publicKey),
    {
      name: "ECDSA",
      namedCurve: "P-256",
    },
    false,
    ["verify"],
  );
  const valid = await crypto.subtle.verify(
    {
      name: "ECDSA",
      hash: "SHA-256",
    },
    key,
    fromBase64Url(signature),
    encoder.encode(`${header}.${claims}`),
  );

  if (!valid) {
    throw new Error("The VAPID token signature does not match the public key.");
  }

  return JSON.parse(Buffer.from(claims, "base64url").toString("utf8")) as VapidClaims;
}
