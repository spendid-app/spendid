import { writeTransaction } from "../db/transaction";
import type { PaymentMethodStore } from "../models/payment-methods";
import { listPaymentMethodsOutsideVersion, replaceEncryptedValue } from "../repositories/payment-methods";
import type { StoredPaymentMethod } from "../repositories/payment-methods";
import { revealPaymentValue, sealPaymentValue } from "./payment-method-values";

/** Payment methods re-encrypted in one transaction, so that no transaction holds the database for long. */
const REENCRYPTION_BATCH_SIZE = 100;

async function reencryptBatch(store: PaymentMethodStore, batch: readonly StoredPaymentMethod[]): Promise<void> {
  const reencrypted = batch.map((paymentMethod) => ({
    id: paymentMethod.id,
    encryptedValue: sealPaymentValue(store.keys, paymentMethod, revealPaymentValue(store.keys, paymentMethod)),
  }));

  await writeTransaction(store.db, async (trx) => {
    await Promise.all(
      reencrypted.map(async ({ id, encryptedValue }) => await replaceEncryptedValue(trx, id, encryptedValue)),
    );
  });
}

/**
 * Re-encrypts with the current key every payment method whose value is encrypted with another key version.
 *
 * Each value is read with the key of its version, so the ring must still hold every version in use. The work goes by
 * batches of {@link REENCRYPTION_BATCH_SIZE} in the order of the identifiers; a payment method added meanwhile is
 * already encrypted with the current key.
 *
 * @param store - Database and keys of the payment methods.
 * @returns The number of payment methods re-encrypted.
 * @throws {UnknownKeyVersionError} A value is encrypted with a version the ring does not hold; the batches before it
 *   stay re-encrypted.
 */
export async function reencryptPaymentMethods(store: PaymentMethodStore): Promise<number> {
  let count = 0;
  let after: string | undefined;

  for (;;) {
    // oxlint-disable-next-line no-await-in-loop -- each batch starts after the last payment method of the previous one
    const batch = await listPaymentMethodsOutsideVersion(
      store.db,
      store.keys.currentVersion,
      after,
      REENCRYPTION_BATCH_SIZE,
    );

    if (batch.length === 0) {
      return count;
    }

    // oxlint-disable-next-line no-await-in-loop -- a batch is written before the next one is read
    await reencryptBatch(store, batch);
    count += batch.length;
    after = batch.at(-1)?.id;
  }
}
