import type { StoredPaymentMethod } from "../repositories/payment-methods";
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

/**
 * Encrypts the value of a payment method with the current key, bound to the payment method and its owner.
 *
 * @param keys - Keys of the payment methods.
 * @param holder - Payment method that will hold the value.
 * @param value - Normalized value in clear.
 */
export function sealPaymentValue(keys: PaymentMethodKeyRing, holder: ValueHolder, value: string): EncryptedValue {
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
