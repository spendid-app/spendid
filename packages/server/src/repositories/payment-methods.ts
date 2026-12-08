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

/** What an edit writes of a payment method; what it leaves out stays as stored. */
export type PaymentMethodChange = {
  readonly label?: string | undefined;
  /** New value, encrypted, with its kind. */
  readonly newValue?: Pick<StoredPaymentMethod, "kind" | "encryptedValue"> | undefined;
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
 * Changes a payment method, keeping its identifier and the time it was added.
 *
 * @param userId - Owner of the payment method.
 * @param paymentMethodId - Payment method to change.
 * @param change - New label, new value or both; at least one of them.
 * @returns The payment method once changed, or `undefined` when the account has none with that identifier.
 */
export async function updatePaymentMethod(
  executor: Executor,
  userId: string,
  paymentMethodId: string,
  { label, newValue }: PaymentMethodChange,
): Promise<StoredPaymentMethod | undefined> {
  const row = await executor
    .updateTable("payment_methods")
    .set({
      label,
      kind: newValue?.kind,
      value_encrypted: newValue && Buffer.from(newValue.encryptedValue.ciphertext),
      key_version: newValue?.encryptedValue.keyVersion,
    })
    .where("id", "=", paymentMethodId)
    .where("user_id", "=", userId)
    .returning(PAYMENT_METHOD_COLUMNS)
    .executeTakeFirst();

  return row === undefined ? undefined : toStoredPaymentMethod(row);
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
 * Reads the payment methods of every account, in the order of their identifiers, after one of them.
 *
 * @param after - Identifier of the last payment method of the previous batch; the first batch when undefined.
 * @param limit - Largest number of payment methods read.
 */
export async function listPaymentMethodsAfter(
  executor: Executor,
  after: string | undefined,
  limit: number,
): Promise<StoredPaymentMethod[]> {
  const query = executor.selectFrom("payment_methods").select(PAYMENT_METHOD_COLUMNS);
  const rows = await (after === undefined ? query : query.where("id", ">", after)).orderBy("id").limit(limit).execute();

  return rows.map(toStoredPaymentMethod);
}

/** Value of a payment method encrypted again, to write in place of the one it was read from. */
export type ReencryptedValue = {
  readonly id: string;
  readonly formerValue: EncryptedValue;
  /** Same value, encrypted with the new key. */
  readonly encryptedValue: EncryptedValue;
};

/**
 * Replaces the stored value of a payment method with its re-encryption, unless it changed since it was read.
 *
 * An owner may give the payment method a new value in the meantime, which the former one must not overwrite.
 *
 * @param reencrypted - Payment method, the value it was read with and its re-encryption.
 */
export async function replaceEncryptedValue(
  executor: Executor,
  { id, formerValue, encryptedValue }: ReencryptedValue,
): Promise<void> {
  await executor
    .updateTable("payment_methods")
    .set({
      value_encrypted: Buffer.from(encryptedValue.ciphertext),
      key_version: encryptedValue.keyVersion,
    })
    .where("id", "=", id)
    .where("value_encrypted", "=", Buffer.from(formerValue.ciphertext))
    .execute();
}
