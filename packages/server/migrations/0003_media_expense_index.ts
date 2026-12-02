import type { Kysely } from "kysely";

/**
 * Indexes the photos by expense.
 *
 * Every attachment route reads the photos of one expense of one group: their list, their count against the limit,
 * an earlier upload of the same bytes, and the purge of a deleted expense.
 *
 * @param db - Database to change, inside the transaction of the migration.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema.createIndex("media_group_expense").on("media").columns(["group_id", "expense_id"]).execute();
}
