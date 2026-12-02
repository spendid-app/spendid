import type { Executor } from "../db/schema";

/** Read of the payment methods of an account by another account, to write in the access log of the owner. */
export type NewPaymentMethodRead = {
  readonly id: string;
  readonly ownerUserId: string;
  readonly readerUserId: string;
  readonly groupId: string;
  readonly readAt: number;
};

/** Read of the payment methods of an account, with the names of the reader and of the group when they still exist. */
export type PaymentMethodReadRecord = {
  readonly id: string;
  readonly readerUserId: string | null;
  readonly readerDisplayName: string | null;
  readonly groupId: string | null;
  readonly groupTitle: string | null;
  /** Milliseconds since the epoch. */
  readonly readAt: number;
};

/** Where a page of the access log starts and how long it is. */
export type ReadPageRange = {
  /** Identifier of the last read of the previous page; the first page when undefined. */
  readonly after: string | undefined;
  readonly limit: number;
};

/**
 * Writes a read of the payment methods of an account in its access log.
 *
 * @param read - The read: owner, reader, group and time.
 */
export async function insertPaymentMethodRead(executor: Executor, read: NewPaymentMethodRead): Promise<void> {
  await executor
    .insertInto("payment_method_reads")
    .values({
      id: read.id,
      owner_user_id: read.ownerUserId,
      reader_user_id: read.readerUserId,
      group_id: read.groupId,
      read_at: read.readAt,
    })
    .execute();
}

/** Place of a read in the access log, newest first: by time, then by identifier. */
type ReadPosition = {
  readonly id: string;
  readonly readAt: number;
};

async function findReadPosition(
  executor: Executor,
  ownerUserId: string,
  readId: string,
): Promise<ReadPosition | undefined> {
  const row = await executor
    .selectFrom("payment_method_reads")
    .select(["id", "read_at"])
    .where("id", "=", readId)
    .where("owner_user_id", "=", ownerUserId)
    .executeTakeFirst();

  return row === undefined
    ? undefined
    : {
        id: row.id,
        readAt: row.read_at,
      };
}

/**
 * Reads one page of the access log of the payment methods of an account, newest first.
 *
 * Reads at the same time come by decreasing identifier. A page after a read that is not in the log of the account is
 * empty.
 *
 * @param ownerUserId - Owner of the payment methods.
 * @param range - Where the page starts and how many reads it holds at most.
 * @returns The reads of the page.
 */
export async function listPaymentMethodReads(
  executor: Executor,
  ownerUserId: string,
  range: ReadPageRange,
): Promise<PaymentMethodReadRecord[]> {
  const after = range.after === undefined ? undefined : await findReadPosition(executor, ownerUserId, range.after);

  if (range.after !== undefined && after === undefined) {
    return [];
  }

  const query = executor
    .selectFrom("payment_method_reads as reads")
    .leftJoin("users", "users.id", "reads.reader_user_id")
    .leftJoin("groups", "groups.id", "reads.group_id")
    .select([
      "reads.id",
      "reads.reader_user_id",
      "users.display_name",
      "reads.group_id",
      "groups.title",
      "reads.read_at",
    ])
    .where("reads.owner_user_id", "=", ownerUserId);
  const page =
    after === undefined
      ? query
      : query.where((eb) =>
          eb.or([
            eb("reads.read_at", "<", after.readAt),
            eb.and([eb("reads.read_at", "=", after.readAt), eb("reads.id", "<", after.id)]),
          ]),
        );
  const rows = await page.orderBy("reads.read_at", "desc").orderBy("reads.id", "desc").limit(range.limit).execute();

  return rows.map((row) => ({
    id: row.id,
    readerUserId: row.reader_user_id,
    readerDisplayName: row.display_name,
    groupId: row.group_id,
    groupTitle: row.title,
    readAt: row.read_at,
  }));
}
