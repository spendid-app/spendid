import type { SelectQueryBuilder } from "kysely";
import type { DatabaseKind } from "../database";

/** Makes a select lock the rows it reads until the end of its transaction, skipping those another one holds. */
export type SkipLockedRows = <DB, TB extends keyof DB, O>(
  query: SelectQueryBuilder<DB, TB, O>,
) => SelectQueryBuilder<DB, TB, O>;

/** Locks the rows read with `FOR UPDATE SKIP LOCKED`, so that two transactions never read the same row. */
function lockSkippingLockedRows<DB, TB extends keyof DB, O>(
  query: SelectQueryBuilder<DB, TB, O>,
): SelectQueryBuilder<DB, TB, O> {
  return query.forUpdate().skipLocked();
}

/** Leaves the select as it is: a write transaction of SQLite runs alone, so no other one reads its rows meanwhile. */
function readRowsAlone<DB, TB extends keyof DB, O>(
  query: SelectQueryBuilder<DB, TB, O>,
): SelectQueryBuilder<DB, TB, O> {
  return query;
}

/**
 * How each engine keeps two write transactions from taking the same rows.
 *
 * PostgreSQL locks the rows a select reads and skips those already locked; SQLite has no row locks and runs one write
 * transaction at a time.
 */
export const SKIP_LOCKED_ROWS: Readonly<Record<DatabaseKind, SkipLockedRows>> = {
  postgres: lockSkippingLockedRows,
  sqlite: readRowsAlone,
};
