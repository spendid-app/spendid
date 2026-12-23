import type { Transaction } from "kysely";
import type { Database } from "../../db/schema";
import { writeTransaction } from "../../db/transaction";
import type { GroupMembership } from "../../models/memberships";
import type { PaymentMethodClear, PaymentMethodStore } from "../../models/payment-methods";
import { lockGroup } from "../../repositories/change-log";
import { findLinkedAccount } from "../../repositories/membership-reads";
import { insertPaymentMethodRead } from "../../repositories/payment-method-reads";
import { listPaymentMethods } from "../../repositories/payment-methods";
import type { StoredPaymentMethod } from "../../repositories/payment-methods";
import { ApiError } from "../../utils/errors";
import { createLogger } from "../../utils/logger";
import { readMembership } from "../groups/membership-access";
import { revealReadablePaymentValue } from "./payment-method-vault";
import { owesInSettlementPlan } from "../expenses/settlement-plan";
import type { EpochMs } from "../../utils/time";

const log = createLogger("accounts");

/** Request of a member for the payment methods of the account linked to a participant of their group. */
export type DisclosureRequest = {
  readonly reader: GroupMembership;
  readonly participantId: string;
  readonly now: EpochMs;
};

function notShared(): ApiError {
  return new ApiError("not_found", "The participant has no payment methods shared with this account.");
}

/**
 * Takes the group lock, then finds the account whose payment methods the reader may read.
 *
 * That account is the one linked to a participant the reader owes. The membership of the reader, the linked account and
 * the settlement plan are all read under the lock, which every write of the group takes: none of them changes before
 * the transaction ends.
 */
async function lockAndFindCreditor(trx: Transaction<Database>, request: DisclosureRequest): Promise<string> {
  const { reader, participantId } = request;
  const groupId = reader.group.id;

  await lockGroup(trx, groupId);

  const current = await readMembership(trx, reader.userId, groupId);
  const ownerUserId = await findLinkedAccount(trx, groupId, participantId);

  // A reader who is none of the participants owes nobody.
  if (ownerUserId === undefined || current.participantId === null) {
    throw notShared();
  }

  if (!(await owesInSettlementPlan(trx, groupId, current.participantId, participantId))) {
    throw notShared();
  }

  return ownerUserId;
}

/** Checks the reader, writes the read in the owner's access log and reads the payment methods, in one transaction. */
async function readAndLog(store: PaymentMethodStore, request: DisclosureRequest): Promise<StoredPaymentMethod[]> {
  return await writeTransaction(store.db, async (trx) => {
    const ownerUserId = await lockAndFindCreditor(trx, request);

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
 * @returns The payment methods of the owner, in the order they were added, values in clear; one whose value cannot be
 *   read is left out.
 * @throws {ApiError} `not_found` when the reader is no longer a member of the group, no member account is linked to
 *   the participant, or the reader does not owe it; `group_deleted` when the group was deleted.
 */
export async function discloseParticipantPaymentMethods(
  store: PaymentMethodStore,
  request: DisclosureRequest,
): Promise<PaymentMethodClear[]> {
  const paymentMethods = await readAndLog(store, request);
  const disclosed = paymentMethods.flatMap((paymentMethod) => {
    const value = revealReadablePaymentValue(store.keys, paymentMethod);

    return value === undefined ? [] : [{ kind: paymentMethod.kind, label: paymentMethod.label, value }];
  });

  log.debug("The payment methods of a participant were disclosed to a debtor.", {
    groupId: request.reader.group.id,
    readerUserId: request.reader.userId,
    participantId: request.participantId,
    disclosed: disclosed.length,
    unreadable: paymentMethods.length - disclosed.length,
  });

  return disclosed;
}
