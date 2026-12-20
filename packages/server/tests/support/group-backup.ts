import type { Kysely, Selectable, Transaction } from "kysely";
import type { Database } from "../../src/db/schema";
import { writeTransaction } from "../../src/db/transaction";
import { GROUP_TABLES } from "./group-tables";
import type { GroupTable } from "./group-tables";

/** Rows of a table, as a backup holds them. */
type Rows<Table extends keyof Database> = Selectable<Database[Table]>[];

/** Rows of every table of a group. */
type GroupRows = {
  readonly [Table in GroupTable]: Rows<Table>;
};

/** Every row of one group, as a backup of the database holds them. */
export type GroupBackup = {
  readonly group: Selectable<Database["groups"]>;
  readonly rows: GroupRows;
};

function hasEveryGroupTable(rows: object): rows is GroupRows {
  return GROUP_TABLES.every((table) => table in rows);
}

async function selectRowsOf(trx: Transaction<Database>, groupId: string): Promise<GroupRows> {
  const entries = await Promise.all(
    GROUP_TABLES.map(async (table) => [
      table,
      await trx.selectFrom(table).selectAll().where("group_id", "=", groupId).execute(),
    ]),
  );

  const rows: object = Object.fromEntries(entries);

  if (!hasEveryGroupTable(rows)) {
    throw new Error("The copy of a group misses a table.");
  }

  return rows;
}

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
    rows: await selectRowsOf(trx, groupId),
  }));
}

async function deleteRowsOf(trx: Transaction<Database>, groupId: string): Promise<void> {
  for (const table of GROUP_TABLES.toReversed()) {
    await trx.deleteFrom(table).where("group_id", "=", groupId).execute();
  }
}

async function insertRowsOf(trx: Transaction<Database>, rows: GroupRows): Promise<void> {
  for (const table of GROUP_TABLES) {
    // An insert needs one row at least.
    if (rows[table].length > 0) {
      await trx.insertInto(table).values(rows[table]).execute();
    }
  }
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
    await insertRowsOf(trx, backup.rows);
  });
}
