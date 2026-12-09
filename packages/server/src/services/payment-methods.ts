import { MAX_PAYMENT_METHODS_PER_ACCOUNT } from "@spendid/shared";
import { writeTransaction } from "../db/transaction";
import type {
  PaymentMethodInput,
  PaymentMethodMasked,
  PaymentMethodStore,
  PaymentMethodUpdate,
} from "../models/payment-methods";
import { UNREADABLE_MASKED_VALUE, maskPaymentValue } from "../models/payment-method-values";
import {
  countPaymentMethods,
  deletePaymentMethod,
  insertPaymentMethod,
  listPaymentMethods,
  updatePaymentMethod,
} from "../repositories/payment-methods";
import type { PaymentMethodChange, StoredPaymentMethod } from "../repositories/payment-methods";
import { lockAccount } from "../repositories/users";
import { ApiError } from "../utils/errors";
import { createLogger } from "../utils/logger";
import { revealReadablePaymentValue, sealPaymentValue } from "./payment-method-vault";

const log = createLogger("accounts");

/** Masks the value of a payment method; `undefined` stands for a value that cannot be read. */
function maskPaymentMethod(
  paymentMethod: Pick<StoredPaymentMethod, "id" | "kind" | "label">,
  value: string | undefined,
): PaymentMethodMasked {
  return {
    id: paymentMethod.id,
    kind: paymentMethod.kind,
    label: paymentMethod.label,
    maskedValue: value === undefined ? UNREADABLE_MASKED_VALUE : maskPaymentValue(paymentMethod.kind, value),
    unreadable: value === undefined,
  };
}

function toMaskedPaymentMethod(store: PaymentMethodStore, paymentMethod: StoredPaymentMethod): PaymentMethodMasked {
  return maskPaymentMethod(paymentMethod, revealReadablePaymentValue(store.keys, paymentMethod));
}

function noSuchPaymentMethod(): ApiError {
  return new ApiError("not_found", "The account has no such payment method.");
}

/** Writes an edit as it is stored: a new value sealed with the current key, bound to its payment method. */
function toStoredChange(
  store: PaymentMethodStore,
  holder: Pick<StoredPaymentMethod, "id" | "userId">,
  { label, kind, value }: PaymentMethodUpdate,
): PaymentMethodChange {
  return {
    label,
    newValue:
      kind === undefined || value === undefined
        ? undefined
        : { kind, encryptedValue: sealPaymentValue(store.keys, holder, kind, value).encryptedValue },
  };
}

/**
 * Reads the payment methods of the signed-in account, values masked.
 *
 * A payment method whose value cannot be read is listed as `unreadable`, its masked value
 * {@link UNREADABLE_MASKED_VALUE}, so that its owner can still give it a new value or delete it.
 *
 * @param store - Database and keys of the payment methods.
 * @param userId - Signed-in account.
 * @returns Its payment methods, in the order they were added.
 */
export async function listOwnPaymentMethods(store: PaymentMethodStore, userId: string): Promise<PaymentMethodMasked[]> {
  const paymentMethods = await listPaymentMethods(store.db, userId);

  return paymentMethods.map((paymentMethod) => toMaskedPaymentMethod(store, paymentMethod));
}

/**
 * Adds a payment method to the signed-in account, its value encrypted with the current key.
 *
 * @param store - Database and keys of the payment methods.
 * @param userId - Signed-in account.
 * @param input - Validated payment method, its value as typed.
 * @param now - Time of the creation, in milliseconds since the epoch.
 * @returns The payment method, value masked.
 * @throws {ApiError} `invalid_request` when the value does not follow the rule of its kind; `limit_reached` when the
 *   account already has {@link MAX_PAYMENT_METHODS_PER_ACCOUNT} of them.
 */
export async function addPaymentMethod(
  store: PaymentMethodStore,
  userId: string,
  input: PaymentMethodInput,
  now: number,
): Promise<PaymentMethodMasked> {
  const holder = { id: Bun.randomUUIDv7(), userId };
  const sealed = sealPaymentValue(store.keys, holder, input.kind, input.value);
  const paymentMethod: StoredPaymentMethod = {
    ...holder,
    kind: input.kind,
    label: input.label,
    encryptedValue: sealed.encryptedValue,
  };

  await writeTransaction(store.db, async (trx) => {
    await lockAccount(trx, userId);

    if ((await countPaymentMethods(trx, userId)) >= MAX_PAYMENT_METHODS_PER_ACCOUNT) {
      throw new ApiError(
        "limit_reached",
        `The account already has ${MAX_PAYMENT_METHODS_PER_ACCOUNT} payment methods.`,
      );
    }

    await insertPaymentMethod(trx, { ...paymentMethod, createdAt: now });
  });

  log.debug("A payment method was added to an account.", {
    userId,
    methodId: paymentMethod.id,
    kind: paymentMethod.kind,
  });

  return maskPaymentMethod(paymentMethod, sealed.normalized);
}

/**
 * Changes a payment method of the signed-in account, a new value encrypted with the current key.
 *
 * The payment method keeps its identifier and its place in the list, and the access log of the account is left as it
 * is: it records who read the payment methods, not what they held then.
 *
 * @param store - Database and keys of the payment methods.
 * @param userId - Signed-in account.
 * @param paymentMethodId - Payment method to change.
 * @param update - Validated change, its new value as typed.
 * @returns The payment method once changed, value masked.
 * @throws {ApiError} `invalid_request` when the new value does not follow the rule of its kind; `not_found` when the
 *   account has no payment method with that identifier.
 */
export async function updateOwnPaymentMethod(
  store: PaymentMethodStore,
  userId: string,
  paymentMethodId: string,
  update: PaymentMethodUpdate,
): Promise<PaymentMethodMasked> {
  const holder = { id: paymentMethodId, userId };
  const change = toStoredChange(store, holder, update);
  const updated = await writeTransaction(store.db, async (trx) => {
    return await updatePaymentMethod(trx, userId, paymentMethodId, change);
  });

  if (updated === undefined) {
    throw noSuchPaymentMethod();
  }

  log.debug("A payment method of an account was changed.", {
    userId,
    methodId: updated.id,
    kind: updated.kind,
    valueChanged: change.newValue !== undefined,
  });

  return toMaskedPaymentMethod(store, updated);
}

/**
 * Deletes a payment method of the signed-in account.
 *
 * @param store - Database of the payment methods.
 * @param userId - Signed-in account.
 * @param paymentMethodId - Payment method to delete.
 * @throws {ApiError} `not_found` when the account has no payment method with that identifier.
 */
export async function deleteOwnPaymentMethod(
  store: PaymentMethodStore,
  userId: string,
  paymentMethodId: string,
): Promise<void> {
  const deleted = await writeTransaction(store.db, async (trx) => {
    return await deletePaymentMethod(trx, userId, paymentMethodId);
  });

  if (!deleted) {
    throw noSuchPaymentMethod();
  }

  log.debug("A payment method was deleted from an account.", { userId, methodId: paymentMethodId });
}
