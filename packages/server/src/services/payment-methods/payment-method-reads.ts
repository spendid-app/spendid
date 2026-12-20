import { isoTime } from "../../utils/time";
import type { Kysely } from "kysely";
import type { Database } from "../../db/schema";
import type { PageQuery } from "../../models/fields";
import type { PaymentMethodRead, PaymentMethodReadPage } from "../../models/payment-methods";
import { listPaymentMethodReads } from "../../repositories/payment-method-reads";
import { cutPage } from "../../utils/pagination";
import type { PaymentMethodReadRecord } from "../../repositories/payment-method-reads";

function toPaymentMethodRead(record: PaymentMethodReadRecord): PaymentMethodRead {
  return { ...record, readAt: isoTime(record.readAt) };
}

/**
 * Reads one page of the access log of the payment methods of the signed-in account, newest first.
 *
 * @param userId - Signed-in account, owner of the payment methods.
 * @param query - Size of the page and cursor of the previous one.
 * @returns The page, with the cursor of the next one or `null` on the last page.
 */
export async function listOwnPaymentMethodReads(
  db: Kysely<Database>,
  userId: string,
  query: PageQuery,
): Promise<PaymentMethodReadPage> {
  const reads = await listPaymentMethodReads(db, userId, { after: query.cursor, limit: query.limit + 1 });
  const { items, hasMore } = cutPage(reads, query.limit);
  const last = items.at(-1);

  return { items: items.map(toPaymentMethodRead), nextCursor: hasMore && last !== undefined ? last.id : null };
}
