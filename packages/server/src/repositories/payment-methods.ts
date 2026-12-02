import type { PaymentMethodKind } from "@spendid/shared";
import type { Executor } from "../db/schema";
import type { EncryptedValue } from "../utils/payment-method-cipher";

/** Payment method as stored: its value encrypted, with the version of its key. */
export type StoredPaymentMethod = {
  readonly id: string;
  readonly userId: string;
  readonly kind: PaymentMethodKind;
  readonly label: string;
  readonly encryptedValue: EncryptedValue;
};

/** Payment method to write, its value already encrypted. */
export type NewPaymentMethod = StoredPaymentMethod & {
  readonly createdAt: number;
};

type PaymentMethodRow = {
  id: string;
  user_id: string;
  kind: PaymentMethodKind;
  label: string;
  value_encrypted: Uint8Array;
  key_version: number;
};

const PAYMENT_METHOD_COLUMNS = ["id", "user_id", "kind", "label", "value_encrypted", "key_version"] as const;

function toStoredPaymentMethod(row: PaymentMethodRow): StoredPaymentMethod {
  return {
    id: row.id,
    userId: row.user_id,
    kind: row.kind,
    label: row.label,
    encryptedValue: {
      ciphertext: row.value_encrypted,
      keyVersion: row.key_version,
    },
  };
}

/**
 * Writes a payment method of an account.
 *
 * @param paymentMethod - Payment method to write, its value encrypted.
 */
export async function insertPaymentMethod(executor: Executor, paymentMethod: NewPaymentMethod): Promise<void> {
  await executor
    .insertInto("payment_methods")
    .values({
      id: paymentMethod.id,
      user_id: paymentMethod.userId,
      kind: paymentMethod.kind,
      label: paymentMethod.label,
      value_encrypted: Buffer.from(paymentMethod.encryptedValue.ciphertext),
      key_version: paymentMethod.encryptedValue.keyVersion,
      created_at: paymentMethod.createdAt,
    })
    .execute();
}

/**
 * Reads the payment methods of an account.
 *
 * @param userId - Owner of the payment methods.
 * @returns Its payment methods, in the order they were added.
 */
export async function listPaymentMethods(executor: Executor, userId: string): Promise<StoredPaymentMethod[]> {
  const rows = await executor
    .selectFrom("payment_methods")
    .select(PAYMENT_METHOD_COLUMNS)
    .where("user_id", "=", userId)
    .orderBy("created_at")
    .orderBy("id")
    .execute();

  return rows.map(toStoredPaymentMethod);
}

/**
 * Counts the payment methods of an account.
 *
 * @param userId - Owner of the payment methods.
 */
export async function countPaymentMethods(executor: Executor, userId: string): Promise<number> {
  const { count } = await executor
    .selectFrom("payment_methods")
    .select((eb) => eb.fn.countAll().as("count"))
    .where("user_id", "=", userId)
    .executeTakeFirstOrThrow();

  return Number(count);
}

/**
 * Deletes a payment method of an account.
 *
 * @param userId - Owner of the payment method.
 * @param paymentMethodId - Payment method to delete.
 * @returns Whether the account had that payment method.
 */
export async function deletePaymentMethod(
  executor: Executor,
  userId: string,
  paymentMethodId: string,
): Promise<boolean> {
  const result = await executor
    .deleteFrom("payment_methods")
    .where("id", "=", paymentMethodId)
    .where("user_id", "=", userId)
    .executeTakeFirst();

  return result.numDeletedRows > 0n;
}

/**
 * Reads payment methods whose value is encrypted with another key version than one, in the order of their identifiers.
 *
 * @param keyVersion - Version to leave out, the current one.
 * @param after - Identifier of the last payment method of the previous batch; the first batch when undefined.
 * @param limit - Largest number of payment methods read.
 */
export async function listPaymentMethodsOutsideVersion(
  executor: Executor,
  keyVersion: number,
  after: string | undefined,
  limit: number,
): Promise<StoredPaymentMethod[]> {
  const query = executor
    .selectFrom("payment_methods")
    .select(PAYMENT_METHOD_COLUMNS)
    .where("key_version", "!=", keyVersion);
  const rows = await (after === undefined ? query : query.where("id", ">", after)).orderBy("id").limit(limit).execute();

  return rows.map(toStoredPaymentMethod);
}

/**
 * Replaces the stored value of a payment method, re-encrypted with another key version.
 *
 * @param paymentMethodId - Payment method to change.
 * @param encryptedValue - Same value, encrypted with the new key.
 */
export async function replaceEncryptedValue(
  executor: Executor,
  paymentMethodId: string,
  encryptedValue: EncryptedValue,
): Promise<void> {
  await executor
    .updateTable("payment_methods")
    .set({
      value_encrypted: Buffer.from(encryptedValue.ciphertext),
      key_version: encryptedValue.keyVersion,
    })
    .where("id", "=", paymentMethodId)
    .execute();
}
