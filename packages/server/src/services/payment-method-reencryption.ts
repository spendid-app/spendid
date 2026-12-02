import { writeTransaction } from "../db/transaction";
import type { PaymentMethodStore } from "../models/payment-methods";
import { listPaymentMethodsAfter, replaceEncryptedValue } from "../repositories/payment-methods";
import type { StoredPaymentMethod } from "../repositories/payment-methods";
import type { EncryptedValue, UndecryptableValueError, UnknownKeyVersionError } from "../utils/payment-method-cipher";
import { isUnreadableValueError, revealPaymentValue, sealPaymentValue } from "./payment-method-values";

/** Payment methods re-encrypted in one transaction, so that no transaction holds the database for long. */
const REENCRYPTION_BATCH_SIZE = 100;

/** Payment method whose value cannot be read, which the re-encryption leaves as it is. */
export type UnreadableStoredValue = {
  readonly id: string;
  readonly keyVersion: number;
  /** No secret is given for its key version, or its value does not authenticate with that secret. */
  readonly error: UndecryptableValueError | UnknownKeyVersionError;
};

/** What a re-encryption did. */
export type Reencryption = {
  /** Payment methods now encrypted with the current key. */
  readonly count: number;
  readonly unreadable: readonly UnreadableStoredValue[];
};

/** Value of a payment method encrypted again, to write in place of the former one. */
type Replacement = {
  readonly id: string;
  readonly encryptedValue: EncryptedValue;
};

/**
 * Payment method of a batch once read.
 *
 * Its value encrypted with the current key, `undefined` when it already is, or why it cannot be read.
 */
type ReadOutcome = { readonly replacement: Replacement | undefined } | { readonly unreadable: UnreadableStoredValue };

/** Reads a value with the key of its version, and encrypts it with the current key when that is another one. */
function reencryptValue(store: PaymentMethodStore, paymentMethod: StoredPaymentMethod): ReadOutcome {
  const { id } = paymentMethod;

  try {
    const value = revealPaymentValue(store.keys, paymentMethod);

    if (paymentMethod.encryptedValue.keyVersion === store.keys.currentVersion) {
      return { replacement: undefined };
    }

    return {
      replacement: {
        id,
        encryptedValue: sealPaymentValue(store.keys, paymentMethod, value),
      },
    };
  } catch (error) {
    if (!isUnreadableValueError(error)) {
      throw error;
    }

    return {
      unreadable: {
        id,
        keyVersion: paymentMethod.encryptedValue.keyVersion,
        error,
      },
    };
  }
}

/** Re-encrypts in one transaction the values of a batch that can be read, and reports the others. */
async function reencryptBatch(store: PaymentMethodStore, batch: readonly StoredPaymentMethod[]): Promise<Reencryption> {
  const outcomes = batch.map((paymentMethod) => reencryptValue(store, paymentMethod));
  const replacements = outcomes.flatMap((outcome) =>
    "replacement" in outcome && outcome.replacement !== undefined ? [outcome.replacement] : [],
  );

  await writeTransaction(store.db, async (trx) => {
    await Promise.all(
      replacements.map(async ({ id, encryptedValue }) => await replaceEncryptedValue(trx, id, encryptedValue)),
    );
  });

  return {
    count: replacements.length,
    unreadable: outcomes.flatMap((outcome) => ("unreadable" in outcome ? [outcome.unreadable] : [])),
  };
}

/**
 * Moves every payment method to the current key, and checks that those already on it still decrypt.
 *
 * Each value is read with the key of its version, those of the current one included: they no longer decrypt when
 * `SECRET_KEY` changed without a new version. One that cannot be read is left as it is and reported, and does not keep
 * the others from the current key. The work goes by batches of {@link REENCRYPTION_BATCH_SIZE} in the order of the
 * identifiers; a payment method added meanwhile is already encrypted with the current key.
 *
 * @param store - Database and keys of the payment methods.
 * @returns How many payment methods were re-encrypted, and which cannot be read.
 */
export async function reencryptPaymentMethods(store: PaymentMethodStore): Promise<Reencryption> {
  const unreadable: UnreadableStoredValue[] = [];
  let count = 0;
  let after: string | undefined;

  for (;;) {
    // oxlint-disable-next-line no-await-in-loop -- each batch starts after the last payment method of the previous one
    const batch = await listPaymentMethodsAfter(store.db, after, REENCRYPTION_BATCH_SIZE);

    if (batch.length === 0) {
      return {
        count,
        unreadable,
      };
    }

    // oxlint-disable-next-line no-await-in-loop -- a batch is written before the next one is read
    const done = await reencryptBatch(store, batch);

    count += done.count;
    unreadable.push(...done.unreadable);
    after = batch.at(-1)?.id;
  }
}
