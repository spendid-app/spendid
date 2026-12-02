import type { Kysely } from "kysely";

/**
 * Keeps with each stored result the digest of the mutation it answers.
 *
 * A mutationId sent again with another mutation is then told apart from a replay. The column stays nullable: a result
 * stored before it holds no digest, and is answered again as before.
 *
 * @param db - Database to change, inside the transaction of the migration.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema.alterTable("applied_mutations").addColumn("request_digest", "text").execute();
}
