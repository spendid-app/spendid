import type { PaymentMethodKind } from "@spendid/shared";
import { normalizePaymentValue, paymentValueProblem } from "../models/payment-method-values";
import type { StoredPaymentMethod } from "../repositories/payment-methods";
import { ApiError } from "../utils/errors";
import { createLogger } from "../utils/logger";
import {
  UndecryptableValueError,
  UnknownKeyVersionError,
  decryptPaymentValue,
  encryptPaymentValue,
} from "../utils/payment-method-cipher";
import type { EncryptedValue, PaymentMethodKeyRing, ValueOwner } from "../utils/payment-method-cipher";

const log = createLogger("db");

/** Payment method whose value is encrypted: its identifier and its owner, which the value is bound to. */
type ValueHolder = Pick<StoredPaymentMethod, "id" | "userId">;

function ownerOf(holder: ValueHolder): ValueOwner {
  return {
    paymentMethodId: holder.id,
    userId: holder.userId,
  };
}

/** Value of a payment method as it is stored: encrypted, and in clear in its normalized form. */
export type SealedValue = {
  readonly encryptedValue: EncryptedValue;
  /** Value as it was normalized, for the caller that masks it; it never goes into a log, an error or a response. */
  readonly normalized: string;
};

/**
 * Seals the value of a payment method as its account typed it, bound to the payment method and its owner.
 *
 * The value is normalized, checked against the rule of its kind, then encrypted with the current key.
 *
 * @param keys - Keys of the payment methods.
 * @param holder - Payment method that will hold the value.
 * @param kind - Kind of the payment method.
 * @param typed - Value as the account typed it.
 * @throws {ApiError} `invalid_request` when the value does not follow the rule of its kind; its message never repeats it.
 */
export function sealPaymentValue(
  keys: PaymentMethodKeyRing,
  holder: ValueHolder,
  kind: PaymentMethodKind,
  typed: string,
): SealedValue {
  const normalized = normalizePaymentValue(kind, typed);
  const problem = paymentValueProblem(kind, normalized);

  if (problem !== undefined) {
    throw new ApiError("invalid_request", `The request is invalid (body.value: ${problem}).`);
  }

  return {
    encryptedValue: encryptPaymentValue(keys, normalized, ownerOf(holder)),
    normalized,
  };
}

/**
 * Encrypts a value read from the vault with the current key, bound to its payment method and its owner.
 *
 * @param keys - Keys of the payment methods.
 * @param holder - Payment method that holds the value.
 * @param value - Value in clear, as {@link revealPaymentValue} gave it: already normalized and valid.
 */
export function resealPaymentValue(keys: PaymentMethodKeyRing, holder: ValueHolder, value: string): EncryptedValue {
  return encryptPaymentValue(keys, value, ownerOf(holder));
}

/** Why a stored value cannot be read: no secret for its key version, or it does not authenticate with that secret. */
export type UnreadableReason = "unknown-key" | "not-authentic";

/** What revealing a stored value gives: the value in clear, or why it cannot be read. */
export type Revealed = { readonly value: string } | { readonly unreadable: UnreadableReason };

/**
 * Decrypts the stored value of a payment method with the key of its version.
 *
 * @param keys - Keys of the payment methods.
 * @param paymentMethod - Stored payment method.
 * @returns The value in clear, which never goes into a log, an error or a response other than the debtor's read, or
 *   why it cannot be read.
 */
export function revealPaymentValue(keys: PaymentMethodKeyRing, paymentMethod: StoredPaymentMethod): Revealed {
  try {
    return { value: decryptPaymentValue(keys, paymentMethod.encryptedValue, ownerOf(paymentMethod)) };
  } catch (error) {
    if (error instanceof UnknownKeyVersionError) {
      return { unreadable: "unknown-key" };
    }

    if (error instanceof UndecryptableValueError) {
      return { unreadable: "not-authentic" };
    }

    throw error;
  }
}

/**
 * Decrypts the stored value of a payment method, so that one value that cannot be read does not fail the others.
 *
 * A value is authenticated as it is decrypted: it is the one that was stored, or it is not read at all. One that is
 * not, because its key version has no secret or it was altered, is logged with its payment method and without any value.
 *
 * @param keys - Keys of the payment methods.
 * @param paymentMethod - Stored payment method.
 * @returns The value in clear, as {@link revealPaymentValue} gives it, or `undefined` when it cannot be read.
 */
export function revealReadablePaymentValue(
  keys: PaymentMethodKeyRing,
  paymentMethod: StoredPaymentMethod,
): string | undefined {
  const revealed = revealPaymentValue(keys, paymentMethod);

  if ("value" in revealed) {
    return revealed.value;
  }

  log.error(`The value of the payment method ${paymentMethod.id} cannot be read.`, revealed.unreadable);

  return undefined;
}
