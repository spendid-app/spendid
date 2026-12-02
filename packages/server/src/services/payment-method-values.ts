import type { StoredPaymentMethod } from "../repositories/payment-methods";
import { decryptPaymentValue, encryptPaymentValue } from "../utils/payment-method-cipher";
import type { EncryptedValue, PaymentMethodKeyRing, ValueOwner } from "../utils/payment-method-cipher";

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

/**
 * Decrypts the stored value of a payment method with the key of its version.
 *
 * @param keys - Keys of the payment methods.
 * @param paymentMethod - Stored payment method.
 * @returns The value in clear, which never goes into a log, an error or a response other than the debtor's read.
 */
export function revealPaymentValue(keys: PaymentMethodKeyRing, paymentMethod: StoredPaymentMethod): string {
  return decryptPaymentValue(keys, paymentMethod.encryptedValue, ownerOf(paymentMethod));
}
