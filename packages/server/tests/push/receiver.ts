import { z } from "zod";

/** Subject that the tests give as the VAPID contact of the server. */
export const TEST_VAPID_SUBJECT = "mailto:push-test@example.invalid";

/** Longest lifetime of a VAPID token that push services accept, in seconds. */
export const MAX_VAPID_TOKEN_LIFETIME = 24 * 60 * 60;

const SALT_LENGTH = 16;

const RECORD_SIZE_LENGTH = 4;
const KEY_LENGTH_OFFSET = SALT_LENGTH + RECORD_SIZE_LENGTH;

const LAST_RECORD_DELIMITER = 2;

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

const vapidClaimsParser = z.object({
  aud: z.string(),
  exp: z.number(),
  sub: z.string(),
});

/** Claims of a VAPID token. */
export type VapidClaims = z.infer<typeof vapidClaimsParser>;

const encoder = new TextEncoder();

/** Decodes base64url text, with or without padding. */
export function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  return new Uint8Array(Buffer.from(text, "base64url"));
}

function concat(...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  return new Uint8Array(Buffer.concat(parts));
}

/** Creates a subscription as a browser does, with the private key that decrypts its messages. */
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

/** Decrypts the body of a push request as the browser of the subscription does. */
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
 * Verifies the signature of a VAPID token with the public key of the server.
 *
 * @returns The claims of the token.
 * @throws When the signature does not match.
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

  return vapidClaimsParser.parse(JSON.parse(Buffer.from(claims, "base64url").toString("utf8")));
}
