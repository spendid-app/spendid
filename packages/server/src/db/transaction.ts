import { sql } from "kysely";
import type { Kysely, Transaction } from "kysely";
import type { Database } from "./schema";

/**
 * Name of the savepoints of {@link inSavepoint}.
 *
 * One name is enough: a savepoint is released before the next one starts, and a nested savepoint with the same name
 * hides the outer one until it is released, on both engines.
 */
const SAVEPOINT_NAME = "work";

/**
 * Runs a write operation in one transaction, so that it commits or rolls back as a whole.
 *
 * The transaction keeps the default isolation level of the engine: `READ COMMITTED` on PostgreSQL, while SQLite
 * transactions start with `BEGIN IMMEDIATE` and so run one at a time.
 *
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

/**
 * Runs part of a transaction in a savepoint, so that a failure undoes that part alone and the transaction goes on.
 *
 * Rolling back to the savepoint undoes every write of `work`, the log numbers it took included, and on PostgreSQL
 * leaves the state of a failed statement, after which the transaction would refuse every other query.
 *
 * @param trx - Transaction of the caller, which commits or rolls back the rest.
 * @param work - Part to run; every query it makes goes through `trx`.
 * @returns The result of `work`, its writes kept in the transaction.
 * @throws The error of `work`, once its writes are undone.
 */
export async function inSavepoint<Result>(trx: Transaction<Database>, work: () => Promise<Result>): Promise<Result> {
  await sql`savepoint ${sql.id(SAVEPOINT_NAME)}`.execute(trx);

  try {
    return await work();
  } catch (error) {
    await sql`rollback to savepoint ${sql.id(SAVEPOINT_NAME)}`.execute(trx);
    throw error;
  } finally {
    await sql`release savepoint ${sql.id(SAVEPOINT_NAME)}`.execute(trx);
  }
}
