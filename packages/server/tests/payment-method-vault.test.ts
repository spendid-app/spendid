import { describe, expect, test } from "bun:test";
import type { StoredPaymentMethod } from "../src/repositories/payment-methods";
import { revealPaymentValue, sealPaymentValue } from "../src/services/payment-method-vault";
import { ApiError } from "../src/utils/errors";
import { createPaymentMethodKeyRing } from "../src/utils/payment-method-cipher";

/** Secret, identifiers and ciphertext written once and never regenerated: a change to the format breaks them. */
const FROZEN_SECRET = "frozen-secret-of-the-payment-method-vault-0123456789";

const FROZEN_CIPHERTEXT =
  "b8632cf3e0d1874462966c4265036a931d17816e49d90a8ea0ea14fc0721486df62a1faf5a1d1ef0baadf0a11ed024a4446873b749fb4a";

const IBAN = "FR1420041010050500013M02606";

const FROZEN: StoredPaymentMethod = {
  id: "0190a5c0-0000-7000-8000-000000000001",
  userId: "0190a5c0-0000-7000-8000-000000000002",
  kind: "iban",
  label: "Main account",
  encryptedValue: {
    ciphertext: Buffer.from(FROZEN_CIPHERTEXT, "hex"),
    keyVersion: 1,
  },
};

const keys = createPaymentMethodKeyRing({
  version: 1,
  secret: FROZEN_SECRET,
});

describe("payment method vault", () => {
  test("reveals a frozen ciphertext", () => {
    expect(revealPaymentValue(keys, FROZEN)).toEqual({ value: IBAN });
  });

  test("reveals what it sealed", () => {
    const sealed = sealPaymentValue(keys, FROZEN, "iban", IBAN);

    expect(
      revealPaymentValue(keys, {
        ...FROZEN,
        encryptedValue: sealed.encryptedValue,
      }),
    ).toEqual({ value: IBAN });
  });

  test("seals the normalized value of what was typed, and reveals it", () => {
    const sealed = sealPaymentValue(keys, FROZEN, "iban", "fr14 2004 1010 0505 0001 3m02 606");

    expect(sealed.normalized).toBe(IBAN);
    expect(
      revealPaymentValue(keys, {
        ...FROZEN,
        encryptedValue: sealed.encryptedValue,
      }),
    ).toEqual({ value: IBAN });
  });

  test("refuses a value that does not follow the rule of its kind with invalid_request, without repeating it", () => {
    let error: unknown;

    try {
      sealPaymentValue(keys, FROZEN, "iban", "GB83WEST12345698765432");
    } catch (thrown) {
      error = thrown;
    }

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ code: "invalid_request" });

    const message = error instanceof Error ? error.message : "";

    expect(message).toStartWith("The request is invalid (body.value: ");
    expect(message).not.toContain("GB83");
  });

  test("says unknown-key when no secret is given for the key version", () => {
    const stored = {
      ...FROZEN,
      encryptedValue: {
        ...FROZEN.encryptedValue,
        keyVersion: 7,
      },
    };

    expect(revealPaymentValue(keys, stored)).toEqual({ unreadable: "unknown-key" });
  });

  test("says not-authentic for an altered value, another owner or another secret", () => {
    const altered = Buffer.from(FROZEN.encryptedValue.ciphertext);

    altered[14] = (altered[14] ?? 0) ^ 1;

    const otherSecret = createPaymentMethodKeyRing({
      version: 1,
      secret: "another-secret-of-the-payment-method-vault-0123456",
    });

    expect(
      revealPaymentValue(keys, {
        ...FROZEN,
        encryptedValue: {
          ...FROZEN.encryptedValue,
          ciphertext: altered,
        },
      }),
    ).toEqual({ unreadable: "not-authentic" });
    expect(
      revealPaymentValue(keys, {
        ...FROZEN,
        userId: "0190a5c0-0000-7000-8000-000000000003",
      }),
    ).toEqual({
      unreadable: "not-authentic",
    });
    expect(revealPaymentValue(otherSecret, FROZEN)).toEqual({ unreadable: "not-authentic" });
  });
});
