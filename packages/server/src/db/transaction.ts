import { sql } from "kysely";
import type { Kysely, Transaction } from "kysely";
import { createLogger } from "../utils/logger";
import type { Database } from "./schema";

const log = createLogger("db");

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
 * Runs reads in one transaction, so that they all see the same state of the database while other transactions write.
 *
 * On PostgreSQL the transaction is `REPEATABLE READ` and read only: every statement reads the snapshot taken by the
 * first one, so a write committed in between is not seen, and a read-only transaction never fails with a
 * serialization error. On SQLite the transaction starts with `BEGIN IMMEDIATE` like any other, and the only
 * connection of the process runs nothing else until it ends.
 *
 * @param work - Reads to run; every query they make goes through the transaction they receive.
 * @returns The result of `work`, once the transaction is ended.
 * @throws The error of `work`, once the transaction is rolled back.
 */
export async function readTransaction<Result>(
  db: Kysely<Database>,
  work: (trx: Transaction<Database>) => Promise<Result>,
): Promise<Result> {
  return await db.transaction().setIsolationLevel("repeatable read").setAccessMode("read only").execute(work);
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
 * @throws {LostSavepointError} Undoing the writes of `work` failed too: the transaction is unusable, and the error of
 *   `work` is the cause.
 */
export async function inSavepoint<Result>(trx: Transaction<Database>, work: () => Promise<Result>): Promise<Result> {
  await sql`savepoint ${sql.id(SAVEPOINT_NAME)}`.execute(trx);

  let result: Result;

  try {
    result = await work();
  } catch (error) {
    await undoSavepoint(trx, error);
    throw error;
  }

  await sql`release savepoint ${sql.id(SAVEPOINT_NAME)}`.execute(trx);

  return result;
}

/**
 * Raised when a part of a transaction failed and its savepoint could not be rolled back.
 *
 * The transaction is then unusable: the writes of the part may still be in it, and PostgreSQL refuses every other
 * query of it. Its caller ends it instead of going on; the error of the part is the cause.
 */
export class LostSavepointError extends Error {
  /** @param partError - Error of the part whose savepoint could not be rolled back. */
  constructor(partError: unknown) {
    super(
      "A part of the transaction failed and its savepoint could not be rolled back, so the transaction is unusable.",
      {
        cause: partError,
      },
    );
    this.name = "LostSavepointError";
  }
}

/** Rolls back to the savepoint of a part that failed and releases it; a failure of its own is logged, then raised. */
async function undoSavepoint(trx: Transaction<Database>, partError: unknown): Promise<void> {
  try {
    await sql`rollback to savepoint ${sql.id(SAVEPOINT_NAME)}`.execute(trx);
    await sql`release savepoint ${sql.id(SAVEPOINT_NAME)}`.execute(trx);
  } catch (cleanupError) {
    log.error("The savepoint of a part of a transaction that failed could not be rolled back.", cleanupError);
    throw new LostSavepointError(partError);
  }
}
