import { writeTransaction } from "../db/transaction";
import type { GroupMembership } from "../models/memberships";
import type { PaymentMethodClear, PaymentMethodStore } from "../models/payment-methods";
import { findLinkedAccount } from "../repositories/membership-reads";
import { insertPaymentMethodRead } from "../repositories/payment-method-reads";
import { listPaymentMethods } from "../repositories/payment-methods";
import type { StoredPaymentMethod } from "../repositories/payment-methods";
import { ApiError } from "../utils/errors";
import { revealPaymentValue } from "./payment-method-values";
import { owesInSettlementPlan } from "./settlement-plan";

/** Request of a member for the payment methods of the account linked to a participant of their group. */
export type DisclosureRequest = {
  readonly reader: GroupMembership;
  readonly participantId: string;
  /** Time of the read, in milliseconds since the epoch. */
  readonly now: number;
};

function notShared(): ApiError {
  return new ApiError("not_found", "The participant has no payment methods shared with this account.");
}

/** Finds the account whose payment methods the reader may read: linked to a participant the reader owes. */
async function findCreditorAccount(store: PaymentMethodStore, request: DisclosureRequest): Promise<string> {
  const { reader, participantId } = request;
  const ownerUserId = await findLinkedAccount(store.db, reader.group.id, participantId);

  if (ownerUserId === undefined) {
    throw notShared();
  }

  if (!(await owesInSettlementPlan(store.db, reader.group.id, reader.participantId, participantId))) {
    throw notShared();
  }

  return ownerUserId;
}

/** Reads the payment methods of their owner and writes the read in the owner's access log, together. */
async function readAndLog(
  store: PaymentMethodStore,
  request: DisclosureRequest,
  ownerUserId: string,
): Promise<StoredPaymentMethod[]> {
  return await writeTransaction(store.db, async (trx) => {
    await insertPaymentMethodRead(trx, {
      id: Bun.randomUUIDv7(),
      ownerUserId,
      readerUserId: request.reader.userId,
      groupId: request.reader.group.id,
      readAt: request.now,
    });

    return await listPaymentMethods(trx, ownerUserId);
  });
}

/**
 * Reads in clear the payment methods of the account linked to a participant, for the member who owes it money.
 *
 * Only a member whose participant pays that participant in the current settlement plan of the group may read them;
 * anyone else gets the answer of an unknown participant. Each read is written in the access log of the owner.
 *
 * @param store - Database and keys of the payment methods.
 * @param request - Reader, participant and time of the read.
 * @returns The payment methods of the owner, in the order they were added, values in clear.
 * @throws {ApiError} `not_found` when no member account is linked to the participant, or the reader does not owe it.
 */
export async function discloseParticipantPaymentMethods(
  store: PaymentMethodStore,
  request: DisclosureRequest,
): Promise<PaymentMethodClear[]> {
  const ownerUserId = await findCreditorAccount(store, request);
  const paymentMethods = await readAndLog(store, request, ownerUserId);

  return paymentMethods.map((paymentMethod) => ({
    kind: paymentMethod.kind,
    label: paymentMethod.label,
    value: revealPaymentValue(store.keys, paymentMethod),
  }));
}
