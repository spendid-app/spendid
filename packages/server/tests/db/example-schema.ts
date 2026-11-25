import { sql } from "kysely";
import type { Generated, Kysely, Transaction } from "kysely";
import type { Migration } from "kysely/migration";

type GroupsTable = {
  id: string;
  /** Number of the last log entry of the group, incremented under the row lock. */
  change_seq: Generated<number>;
};

type ChangeLogTable = {
  group_id: string;
  /** Number of the entry, contiguous within the group. */
  seq: number;
  created_at: number;
};

/** Schema created by the example migration, written by hand as Kysely expects it. */
export type ExampleSchema = {
  groups: GroupsTable;
  change_log: ChangeLogTable;
};

/**
 * Example migration, portable to PostgreSQL and SQLite.
 *
 * Identifiers are `text`, counters and timestamps `bigint`, and the primary key of the log makes a duplicate number
 * fail instead of being written.
 */
export const exampleMigration: Migration = {
  async up(db: Kysely<unknown>): Promise<void> {
    await db.schema
      .createTable("groups")
      .addColumn("id", "text", (column) => column.primaryKey())
      .addColumn("change_seq", "bigint", (column) => column.notNull().defaultTo(0))
      .execute();
    await db.schema
      .createTable("change_log")
      .addColumn("group_id", "text", (column) => column.notNull().references("groups.id"))
      .addColumn("seq", "bigint", (column) => column.notNull())
      .addColumn("created_at", "bigint", (column) => column.notNull())
      .addPrimaryKeyConstraint("change_log_pkey", ["group_id", "seq"])
      .execute();
  },
  async down(db: Kysely<unknown>): Promise<void> {
    await db.schema.dropTable("change_log").execute();
    await db.schema.dropTable("groups").execute();
  },
};

/**
 * Writes one log entry of a group, the way every mutation will.
 *
 * The transaction first reads, as a mutation checks its idempotency key before writing: on SQLite this needs the
 * write lock to be taken at the start of the transaction. The number comes from `RETURNING`, never from that read,
 * which may be stale until the row lock is held.
 *
 * @param trx - Write transaction.
 * @param groupId - Group to write to.
 * @returns The number of the new entry.
 */
export async function appendLogEntry(trx: Transaction<ExampleSchema>, groupId: string): Promise<number> {
  await trx.selectFrom("change_log").select("seq").where("group_id", "=", groupId).execute();

  const { change_seq: seq } = await trx
    .updateTable("groups")
    .set({ change_seq: sql<number>`change_seq + 1` })
    .where("id", "=", groupId)
    .returning("change_seq")
    .executeTakeFirstOrThrow();

  await trx
    .insertInto("change_log")
    .values({
      group_id: groupId,
      seq,
      created_at: Date.now(),
    })
    .execute();

  return seq;
}
