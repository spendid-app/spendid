import type { Kysely, Transaction } from "kysely";
import type { Database } from "./schema";

/**
 * Runs a write operation in one transaction, so that it commits or rolls back as a whole.
 *
 * The transaction keeps the default isolation level of the engine: `READ COMMITTED` on PostgreSQL, while SQLite
 * transactions start with `BEGIN IMMEDIATE` and so run one at a time.
 *
 * @param db - Database to open the transaction on.
 * @param work - Operation to run; every query it makes goes through the transaction it receives.
 * @returns The result of `work`, once the transaction is committed.
 * @throws The error of `work`, once the transaction is rolled back.
 */
export async function writeTransaction<Result>(
  db: Kysely<Database>,
  work: (trx: Transaction<Database>) => Promise<Result>,
): Promise<Result> {
  return await db.transaction().execute(work);
}
