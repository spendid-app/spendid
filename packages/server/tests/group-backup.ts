import type { Kysely, Selectable, Transaction } from "kysely";
import type { Database } from "../src/db/schema";
import { writeTransaction } from "../src/db/transaction";

/** Rows of a table, as a backup holds them. */
type Rows<Table extends keyof Database> = Selectable<Database[Table]>[];

/** Every row of one group, as a backup of the database holds them. */
export type GroupBackup = {
  readonly group: Selectable<Database["groups"]>;
  readonly participants: Rows<"participants">;
  readonly categories: Rows<"categories">;
  readonly memberships: Rows<"memberships">;
  readonly expenses: Rows<"expenses">;
  readonly payers: Rows<"expense_payers">;
  readonly shares: Rows<"expense_shares">;
  readonly media: Rows<"media">;
  readonly log: Rows<"change_log">;
  readonly appliedMutations: Rows<"applied_mutations">;
};

/**
 * Copies every row of a group, as a backup of the database taken at that moment holds them.
 *
 * @param db - Database of the application.
 * @param groupId - Group to copy.
 * @returns The rows of the group, its log and its stored results included.
 * @throws {Error} The group does not exist.
 */
export async function backupGroup(db: Kysely<Database>, groupId: string): Promise<GroupBackup> {
  return await writeTransaction(db, async (trx) => ({
    group: await trx.selectFrom("groups").selectAll().where("id", "=", groupId).executeTakeFirstOrThrow(),
    participants: await trx.selectFrom("participants").selectAll().where("group_id", "=", groupId).execute(),
    categories: await trx.selectFrom("categories").selectAll().where("group_id", "=", groupId).execute(),
    memberships: await trx.selectFrom("memberships").selectAll().where("group_id", "=", groupId).execute(),
    expenses: await trx.selectFrom("expenses").selectAll().where("group_id", "=", groupId).execute(),
    payers: await trx.selectFrom("expense_payers").selectAll().where("group_id", "=", groupId).execute(),
    shares: await trx.selectFrom("expense_shares").selectAll().where("group_id", "=", groupId).execute(),
    media: await trx.selectFrom("media").selectAll().where("group_id", "=", groupId).execute(),
    log: await trx.selectFrom("change_log").selectAll().where("group_id", "=", groupId).execute(),
    appliedMutations: await trx.selectFrom("applied_mutations").selectAll().where("group_id", "=", groupId).execute(),
  }));
}

async function deleteRowsOf(trx: Transaction<Database>, groupId: string): Promise<void> {
  await trx.deleteFrom("expense_payers").where("group_id", "=", groupId).execute();
  await trx.deleteFrom("expense_shares").where("group_id", "=", groupId).execute();
  await trx.deleteFrom("media").where("group_id", "=", groupId).execute();
  await trx.deleteFrom("expenses").where("group_id", "=", groupId).execute();
  await trx.deleteFrom("categories").where("group_id", "=", groupId).execute();
  await trx.deleteFrom("memberships").where("group_id", "=", groupId).execute();
  await trx.deleteFrom("participants").where("group_id", "=", groupId).execute();
  await trx.deleteFrom("change_log").where("group_id", "=", groupId).execute();
  await trx.deleteFrom("applied_mutations").where("group_id", "=", groupId).execute();
}

/** Inserts rows unless there are none: an insert needs one row at least. */
async function insertIfAny<Row>(
  rows: readonly Row[],
  insert: (rows: readonly Row[]) => Promise<unknown>,
): Promise<void> {
  if (rows.length > 0) {
    await insert(rows);
  }
}

async function insertRowsOf(trx: Transaction<Database>, backup: GroupBackup): Promise<void> {
  await insertIfAny(backup.participants, async (rows) => await trx.insertInto("participants").values(rows).execute());
  await insertIfAny(backup.categories, async (rows) => await trx.insertInto("categories").values(rows).execute());
  await insertIfAny(backup.memberships, async (rows) => await trx.insertInto("memberships").values(rows).execute());
  await insertIfAny(backup.expenses, async (rows) => await trx.insertInto("expenses").values(rows).execute());
  await insertIfAny(backup.payers, async (rows) => await trx.insertInto("expense_payers").values(rows).execute());
  await insertIfAny(backup.shares, async (rows) => await trx.insertInto("expense_shares").values(rows).execute());
  await insertIfAny(backup.media, async (rows) => await trx.insertInto("media").values(rows).execute());
  await insertIfAny(backup.log, async (rows) => await trx.insertInto("change_log").values(rows).execute());
  await insertIfAny(
    backup.appliedMutations,
    async (rows) => await trx.insertInto("applied_mutations").values(rows).execute(),
  );
}

/**
 * Brings a group back to a backup, as restoring the database does.
 *
 * The rows written since the backup are gone, and the rows of the backup are back with their log numbers, entry
 * identifiers and stored results.
 *
 * @param db - Database of the application.
 * @param backup - Rows of the group, as {@link backupGroup} copied them.
 */
export async function restoreGroup(db: Kysely<Database>, backup: GroupBackup): Promise<void> {
  const { id, ...group } = backup.group;

  await writeTransaction(db, async (trx) => {
    await deleteRowsOf(trx, id);
    await trx.updateTable("groups").set(group).where("id", "=", id).execute();
    await insertRowsOf(trx, backup);
  });
}
