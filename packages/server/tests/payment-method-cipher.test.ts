import { describe, expect, test } from "bun:test";
import {
  UndecryptableValueError,
  UnknownKeyVersionError,
  createPaymentMethodKeyRing,
  decryptPaymentValue,
  encryptPaymentValue,
} from "../src/utils/payment-method-cipher";
import type { EncryptedValue, ValueOwner } from "../src/utils/payment-method-cipher";
import { SECRET_KEY } from "./required-vars";

const NONCE_BYTES = 12;

const TAG_BYTES = 16;

const IBAN = "FR1420041010050500013M02606";

const OWNER: ValueOwner = {
  paymentMethodId: "0190a5c0-0000-7000-8000-000000000001",
  userId: "0190a5c0-0000-7000-8000-000000000002",
};

const OTHER_SECRET = "o".repeat(SECRET_KEY.length);

const ring = createPaymentMethodKeyRing({
  version: 1,
  secret: SECRET_KEY,
});

/** Decrypts a value with WebCrypto, independently of node:crypto: HKDF-SHA256 key, nonce first, tag last. */
async function decryptWithWebCrypto(secret: string, encrypted: EncryptedValue, owner: ValueOwner): Promise<string> {
  const encoder = new TextEncoder();
  const material = await crypto.subtle.importKey("raw", encoder.encode(secret), "HKDF", false, ["deriveKey"]);
  const key = await crypto.subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: new Uint8Array(),
      info: encoder.encode("spendid/payment-methods/aes-256-gcm"),
    },
    material,
    {
      name: "AES-GCM",
      length: 256,
    },
    false,
    ["decrypt"],
  );
  const clear = await crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv: encrypted.ciphertext.slice(0, NONCE_BYTES),
      additionalData: encoder.encode(`${owner.userId}/${owner.paymentMethodId}`),
      tagLength: TAG_BYTES * 8,
    },
    key,
    encrypted.ciphertext.slice(NONCE_BYTES),
  );

  return new TextDecoder().decode(clear);
}

function catchError(work: () => unknown): unknown {
  try {
    work();
  } catch (error) {
    return error;
  }

  throw new Error("The work did not throw.");
}

describe("payment method cipher", () => {
  test("decrypts what it encrypted, with the current key version", () => {
    const encrypted = encryptPaymentValue(ring, IBAN, OWNER);

    expect(encrypted.keyVersion).toBe(1);
    expect(decryptPaymentValue(ring, encrypted, OWNER)).toBe(IBAN);
  });

  test("writes AES-256-GCM with a key derived by HKDF-SHA256 from the secret, as WebCrypto reads it", async () => {
    const encrypted = encryptPaymentValue(ring, IBAN, OWNER);

    expect(await decryptWithWebCrypto(SECRET_KEY, encrypted, OWNER)).toBe(IBAN);
  });

  test("prefixes a random 96-bit nonce and appends a 128-bit tag, and never stores the value in clear", () => {
    const first = encryptPaymentValue(ring, IBAN, OWNER);
    const second = encryptPaymentValue(ring, IBAN, OWNER);

    expect(first.ciphertext.length).toBe(NONCE_BYTES + IBAN.length + TAG_BYTES);
    expect(first.ciphertext.slice(0, NONCE_BYTES)).not.toEqual(second.ciphertext.slice(0, NONCE_BYTES));
    expect(Buffer.from(first.ciphertext).includes(IBAN)).toBe(false);
  });

  test("refuses a value moved to another payment method or another account", () => {
    const encrypted = encryptPaymentValue(ring, IBAN, OWNER);

    expect(
      catchError(() =>
        decryptPaymentValue(ring, encrypted, {
          ...OWNER,
          paymentMethodId: "0190a5c0-0000-7000-8000-000000000003",
        }),
      ),
    ).toBeInstanceOf(UndecryptableValueError);
    expect(
      catchError(() =>
        decryptPaymentValue(ring, encrypted, {
          ...OWNER,
          userId: "0190a5c0-0000-7000-8000-000000000004",
        }),
      ),
    ).toBeInstanceOf(UndecryptableValueError);
  });

  test("refuses an altered value, a truncated one and one from another secret", () => {
    const encrypted = encryptPaymentValue(ring, IBAN, OWNER);
    const altered = Buffer.from(encrypted.ciphertext);

    altered[NONCE_BYTES] = (altered[NONCE_BYTES] ?? 0) ^ 1;

    const otherRing = createPaymentMethodKeyRing({
      version: 1,
      secret: OTHER_SECRET,
    });

    for (const ciphertext of [altered, encrypted.ciphertext.slice(0, NONCE_BYTES + TAG_BYTES - 1)]) {
      expect(
        catchError(() =>
          decryptPaymentValue(
            ring,
            {
              ...encrypted,
              ciphertext,
            },
            OWNER,
          ),
        ),
      ).toBeInstanceOf(UndecryptableValueError);
    }

    expect(catchError(() => decryptPaymentValue(otherRing, encrypted, OWNER))).toBeInstanceOf(UndecryptableValueError);
  });

  test("reads a value of an older version with its own secret, and encrypts with the current one", () => {
    const encryptedBefore = encryptPaymentValue(ring, IBAN, OWNER);
    const rotated = createPaymentMethodKeyRing(
      {
        version: 2,
        secret: OTHER_SECRET,
      },
      [
        {
          version: 1,
          secret: SECRET_KEY,
        },
      ],
    );

    expect(decryptPaymentValue(rotated, encryptedBefore, OWNER)).toBe(IBAN);
    expect(encryptPaymentValue(rotated, IBAN, OWNER).keyVersion).toBe(2);
  });

  test("names the version of a value whose key it does not hold, never the value", () => {
    const encrypted = encryptPaymentValue(ring, IBAN, OWNER);
    const error = catchError(() =>
      decryptPaymentValue(
        ring,
        {
          ...encrypted,
          keyVersion: 7,
        },
        OWNER,
      ),
    );

    expect(error).toBeInstanceOf(UnknownKeyVersionError);
    expect(String(error)).toContain("version 7");
    expect(String(error)).not.toContain(IBAN);
  });
});
