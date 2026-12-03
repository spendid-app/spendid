import type { Insertable } from "kysely";
import type { Database, Executor } from "../db/schema";
import { chunksOf, mapInSequence } from "../utils/sequence";

/**
 * Rows that one insert writes at most.
 *
 * The widest row written this way, an expense, binds 13 parameters, so a chunk stays well below what PostgreSQL
 * (65,535) and a stock SQLite (32,766) bind.
 */
const ROWS_PER_INSERT = 1000;

/**
 * Inserts rows into a table, in as many statements as the parameters they bind need.
 *
 * @param table - Table that gets the rows.
 * @param rows - Rows to insert, in order; none writes nothing.
 */
export async function insertInChunks<Table extends keyof Database>(
  executor: Executor,
  table: Table,
  rows: readonly Insertable<Database[Table]>[],
): Promise<void> {
  await mapInSequence(chunksOf(rows, ROWS_PER_INSERT), async (chunk) => {
    await executor.insertInto(table).values(chunk).execute();
  });
}
