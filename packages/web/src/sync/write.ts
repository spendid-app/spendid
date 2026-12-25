import type { Table } from "dexie";
import { v7 as uuidv7 } from "uuid";
import { AccountChangedError } from "./accountChange";
import type { LocalDatabase } from "./database";
import { computeExpenseShares } from "./expenseShares";
import { isDeletion, targetOf, type LocalChange, type MutationTarget } from "./mutations";
import { Outbox } from "./outbox";

/** Revision of an entity in the local copy, `undefined` when the copy does not hold it. */
async function revisionOf(
  database: LocalDatabase,
  groupId: string,
  target: MutationTarget,
): Promise<number | undefined> {
  const key: [string, string] = [groupId, target.entityId];

  if (target.entity === "group") {
    return (await database.groups.get(groupId))?.group.rev;
  }

  const table = {
    participant: database.participants,
    category: database.categories,
    expense: database.expenses,
  }[target.entity];

  return (await table.get(key))?.entity.rev;
}

async function readOutbox(database: LocalDatabase, groupId: string): Promise<Outbox> {
  return new Outbox(groupId, await database.outbox.where("groupId").equals(groupId).sortBy("order"));
}

/**
 * Puts a change at the end of the outbox of a group, inside the transaction of the caller.
 *
 * @throws {AccountChangedError} The copy of the group belongs to another account than the one the page shows.
 * @throws {Error} The copy of the group is not loaded, or the deletion targets an entity the copy does not show.
 */
async function queueChange(
  database: LocalDatabase,
  groupId: string,
  change: LocalChange,
  mutationId: string,
): Promise<void> {
  const local = await database.groups.get(groupId);

  if (local === undefined) {
    throw new Error(`The group ${groupId} has no local copy to write to.`);
  }

  // Another tab may have copied the group for the account it signed in with: the change would leave under its name.
  if (database.accountId !== undefined && local.group.userId !== database.accountId) {
    throw new AccountChangedError();
  }

  const outbox = await readOutbox(database, groupId);
  const target = targetOf(change, groupId);
  const knownRev = await revisionOf(database, groupId, target);
  const earlier = outbox.lastMutationOf(change);
  /* The group shows the entity when the last mutation of the outbox writes it, or the copy when there is none. */
  const shown = earlier === undefined ? knownRev !== undefined : !isDeletion(earlier);

  if (isDeletion(change) && !shown) {
    throw new Error(`The ${target.entity} ${target.entityId} to delete is not in the group ${groupId}.`);
  }

  const entry = outbox.queue(change, {
    mutationId,
    createdAt: new Date().toISOString(),
    knownRev,
    lastSeq: local.lastSeq,
  });
  await database.outbox.add(entry);
}

function writeTables(database: LocalDatabase): Table[] {
  return [database.groups, database.outbox, ...database.entityTables()];
}

/**
 * Writes a change of the user in a group: it goes at the end of the outbox, and the local copy shows it at once.
 *
 * The change is checked first as the server will check it: the shares and the payers of an expense with `core`, and a
 * deletion against what the copy shows. It is sent by the next synchronization of the group.
 *
 * @param database - The local database.
 * @param groupId - The group, whose copy is loaded.
 * @param change - The change.
 * @returns The identifier of the mutation, which a retry keeps.
 * @throws {SplitError | BalanceError | MoneyError} The expense breaks a rule of `core`.
 * @throws {AccountChangedError} The copy of the group belongs to another account than the one the page shows.
 * @throws {Error} The copy of the group is not loaded, or the deletion targets an entity the copy does not show.
 */
export async function writeChange(database: LocalDatabase, groupId: string, change: LocalChange): Promise<string> {
  if (change.type === "expense.upsert") {
    computeExpenseShares(change.expense);
  }

  const mutationId = uuidv7();

  await database.transaction("rw", writeTables(database), async () => {
    await queueChange(database, groupId, change, mutationId);
  });

  return mutationId;
}
