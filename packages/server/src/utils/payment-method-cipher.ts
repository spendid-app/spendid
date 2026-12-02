import { createCipheriv, createDecipheriv, createSecretKey, hkdfSync, randomBytes } from "node:crypto";
import type { KeyObject } from "node:crypto";

const CIPHER = "aes-256-gcm";

/** Bytes of an AES-256 key. */
const KEY_BYTES = 32;

/** Bytes of the random nonce written before each ciphertext: 96 bits, the size GCM is designed for. */
const NONCE_BYTES = 12;

/** Bytes of the authentication tag written after each ciphertext. */
const TAG_BYTES = 16;

const KEY_DERIVATION_DIGEST = "sha256";

/**
 * Context of the key derivation, so that no key derived from the same secret for another use opens a payment method.
 *
 * Changing it makes every stored value unreadable.
 */
const KEY_DERIVATION_CONTEXT = "spendid/payment-methods/aes-256-gcm";

/** Version of the key that encrypts the values of a new instance, the default of `payment_methods.key_version`. */
export const INITIAL_KEY_VERSION = 1;

/** Secret of one version of the payment method key. */
export type VersionedSecret = {
  readonly version: number;
  readonly secret: string;
};

/** Keys of the payment methods: the version that encrypts, and every version that can still be read. */
export type PaymentMethodKeyRing = {
  /** Version written with every new or re-encrypted value. */
  readonly currentVersion: number;
  /** Key of each readable version, the current one included. */
  readonly keys: ReadonlyMap<number, KeyObject>;
};

/** Value encrypted with one version of the key: the nonce, the ciphertext and the tag, in that order. */
export type EncryptedValue = {
  readonly ciphertext: Uint8Array;
  readonly keyVersion: number;
};

/**
 * Payment method a value belongs to, authenticated with the value.
 *
 * A ciphertext copied to another payment method or another account no longer decrypts, so a write to the database
 * cannot give one account the payment details of another.
 */
export type ValueOwner = {
  readonly paymentMethodId: string;
  readonly userId: string;
};

/** Raised when a stored value names a key version that the server does not hold. */
export class UnknownKeyVersionError extends Error {
  constructor(version: number) {
    super(`No key of version ${version} is configured to read the payment methods encrypted with it.`);
    this.name = "UnknownKeyVersionError";
  }
}

/** Raised when a stored value does not decrypt: altered, moved to another payment method, or from another secret. */
export class UndecryptableValueError extends Error {
  constructor(version: number) {
    super(`A payment method does not decrypt with the key of version ${version}.`);
    this.name = "UndecryptableValueError";
  }
}

function deriveKey(secret: string): KeyObject {
  const key = hkdfSync(KEY_DERIVATION_DIGEST, secret, new Uint8Array(), KEY_DERIVATION_CONTEXT, KEY_BYTES);

  return createSecretKey(new Uint8Array(key));
}

function associatedData(owner: ValueOwner): Buffer {
  return Buffer.from(`${owner.userId}/${owner.paymentMethodId}`, "utf8");
}

function keyOfVersion(ring: PaymentMethodKeyRing, version: number): KeyObject {
  const key = ring.keys.get(version);

  if (key === undefined) {
    throw new UnknownKeyVersionError(version);
  }

  return key;
}

/**
 * Derives the keys of the payment methods from the secrets of their versions, by HKDF-SHA256.
 *
 * @param current - Secret of the version that encrypts, `SECRET_KEY`.
 * @param older - Secrets of older versions, still read until their values are re-encrypted.
 * @returns The key ring.
 */
export function createPaymentMethodKeyRing(
  current: VersionedSecret,
  older: readonly VersionedSecret[] = [],
): PaymentMethodKeyRing {
  const secrets = [current, ...older];

  return {
    currentVersion: current.version,
    keys: new Map(secrets.map((secret) => [secret.version, deriveKey(secret.secret)])),
  };
}

/**
 * Encrypts the value of a payment method with the current key, AES-256-GCM and a random 96-bit nonce.
 *
 * @param ring - Keys of the payment methods.
 * @param value - Value in clear.
 * @param owner - Payment method the value belongs to, authenticated with it.
 * @returns The nonce, the ciphertext and the tag, with the version of the key.
 */
export function encryptPaymentValue(ring: PaymentMethodKeyRing, value: string, owner: ValueOwner): EncryptedValue {
  const nonce = randomBytes(NONCE_BYTES);
  const cipher = createCipheriv(CIPHER, keyOfVersion(ring, ring.currentVersion), nonce, { authTagLength: TAG_BYTES });

  cipher.setAAD(associatedData(owner));

  const body = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);

  return {
    ciphertext: Buffer.concat([nonce, body, cipher.getAuthTag()]),
    keyVersion: ring.currentVersion,
  };
}

/**
 * Decrypts the value of a payment method with the key of its version.
 *
 * @param ring - Keys of the payment methods.
 * @param encrypted - Stored value and the version of its key.
 * @param owner - Payment method the value was encrypted for.
 * @returns The value in clear.
 * @throws {UnknownKeyVersionError} The ring holds no key of that version.
 * @throws {UndecryptableValueError} The value does not authenticate with that key and owner.
 */
export function decryptPaymentValue(ring: PaymentMethodKeyRing, encrypted: EncryptedValue, owner: ValueOwner): string {
  const key = keyOfVersion(ring, encrypted.keyVersion);
  const stored = Buffer.from(encrypted.ciphertext);

  if (stored.length < NONCE_BYTES + TAG_BYTES) {
    throw new UndecryptableValueError(encrypted.keyVersion);
  }

  const nonce = stored.subarray(0, NONCE_BYTES);
  const tag = stored.subarray(stored.length - TAG_BYTES);
  const body = stored.subarray(NONCE_BYTES, stored.length - TAG_BYTES);
  const decipher = createDecipheriv(CIPHER, key, nonce, { authTagLength: TAG_BYTES });

  decipher.setAAD(associatedData(owner));
  decipher.setAuthTag(tag);

  try {
    return Buffer.concat([decipher.update(body), decipher.final()]).toString("utf8");
  } catch {
    throw new UndecryptableValueError(encrypted.keyVersion);
  }
}
