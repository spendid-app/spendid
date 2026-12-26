import { entitiesOf } from "./entityNames";
import type { NamedEntity } from "./notices";
import {
  schemas,
  type Change,
  type ChangesPage,
  type Group,
  type MutationResult,
  type SnapshotPage,
} from "@spendid/client";
import type { Table } from "dexie";
import type { GroupRow, LocalDatabase, LocalGroup } from "./database";
import type { MutationTarget } from "./mutations";
import { Outbox } from "./outbox";
import { isUnsent } from "./unsent";

/** Revision of a state of an entity, `undefined` for an entity without one (a membership, a photo). */
function revisionOf(entity: object): number | undefined {
  return "rev" in entity && typeof entity.rev === "number" ? entity.rev : undefined;
}

/**
 * Writes the state of an entity unless the local copy holds the same revision or a newer one.
 *
 * An entity without a revision is always written.
 */
async function upsertRow<T extends object>(
  table: Table<GroupRow<T>, [string, string]>,
  row: GroupRow<T>,
): Promise<void> {
  const local = await table.get([row.groupId, row.id]);
  const localRev = local === undefined ? undefined : revisionOf(local.entity);
  const rev = revisionOf(row.entity);

  if (localRev !== undefined && rev !== undefined && localRev >= rev) {
    return;
  }

  await table.put(row);
}

async function removeExpense(database: LocalDatabase, groupId: string, expenseId: string): Promise<void> {
  await database.expenses.delete([groupId, expenseId]);
  // Deleting an expense writes no log row for its photos: they go with it.
  await database.media
    .where("groupId")
    .equals(groupId)
    .filter((row) => row.entity.expenseId === expenseId)
    .delete();
}

async function updateGroup(database: LocalDatabase, groupId: string, data: unknown): Promise<void> {
  const group = schemas.zGroup.parse(data);
  const local = await database.groups.get(groupId);

  if (local !== undefined && local.group.rev < group.rev) {
    await database.groups.put({ ...local, group });
  }
}

/** A state of an entity sent by the server: `null` when the entity is deleted. */
interface EntityState {
  readonly entity: Change["entity"];
  readonly entityId: string;
  readonly data: unknown;
}

async function applyState(database: LocalDatabase, groupId: string, state: EntityState): Promise<void> {
  const { entityId, data } = state;

  switch (state.entity) {
    case "group": {
      // A deleted group answers every later request with 410, which purges the copy.
      return data === null ? undefined : updateGroup(database, groupId, data);
    }

    case "participant": {
      return data === null
        ? database.participants.delete([groupId, entityId])
        : upsertRow(database.participants, { groupId, id: entityId, entity: schemas.zParticipant.parse(data) });
    }

    case "category": {
      return data === null
        ? database.categories.delete([groupId, entityId])
        : upsertRow(database.categories, { groupId, id: entityId, entity: schemas.zCategory.parse(data) });
    }

    case "membership": {
      return data === null
        ? database.memberships.delete([groupId, entityId])
        : upsertRow(database.memberships, { groupId, id: entityId, entity: schemas.zMembership.parse(data) });
    }

    case "expense": {
      return data === null
        ? removeExpense(database, groupId, entityId)
        : upsertRow(database.expenses, { groupId, id: entityId, entity: schemas.zExpense.parse(data) });
    }

    case "media": {
      return data === null
        ? database.media.delete([groupId, entityId])
        : upsertRow(database.media, { groupId, id: entityId, entity: schemas.zMedia.parse(data) });
    }

    default: {
      // An entity kind that a later server added: this version shows nothing of it.
      return undefined;
    }
  }
}

/** Applies the changes in their order, from an index, without copying the list: a catch-up may hold thousands. */
async function applyChangeList(
  database: LocalDatabase,
  groupId: string,
  changes: readonly Change[],
  index = 0,
): Promise<void> {
  const change = changes[index];

  if (change === undefined) {
    return;
  }

  await applyState(database, groupId, change);
  await applyChangeList(database, groupId, changes, index + 1);
}

/** Lets the acknowledged mutations that the log of the copy reached leave the outbox. */
async function releaseReached(database: LocalDatabase, groupId: string, lastSeq: number): Promise<void> {
  const entries = await database.outbox.where("groupId").equals(groupId).sortBy("order");
  const outbox = new Outbox(groupId, entries);
  outbox.completePull(lastSeq);
  await database.outbox.bulkDelete([...outbox.removedOrders]);
}

/** Records the log entry the copy reached, and releases the mutations that the log reached. */
async function advanceTo(database: LocalDatabase, local: LocalGroup, last: ChangesPage): Promise<void> {
  await database.groups.put({ ...local, lastSeq: last.nextSeq, lastEntryId: last.nextEntryId });
  await releaseReached(database, local.id, last.nextSeq);
}

function writeTables(database: LocalDatabase): Table[] {
  return [database.groups, database.outbox, ...database.entityTables()];
}

/**
 * Applies the pages of a catch-up to the local copy of a group, in one transaction.
 *
 * Each state is written unless the copy holds the same revision or a newer one; `null` removes the entity, and the
 * photos of a removed expense go with it. The copy then records `nextSeq` and `nextEntryId` of the last page, together.
 * Nothing is written when the copy was cleared while the pages were read. Nor are they applied when the copy is already
 * past them: without the Web Locks API, another tab may have caught up further meanwhile, and older pages would bring
 * back what later ones deleted.
 *
 * @param database - The local database.
 * @param groupId - The group, whose copy was loaded when the pages were asked for.
 * @param pages - Every page of the catch-up, in order, the last one without `hasMore`.
 * @param generation - Generation of the database when the pages were asked for.
 */
export async function applyChangePages(
  database: LocalDatabase,
  groupId: string,
  pages: readonly ChangesPage[],
  generation: number,
): Promise<void> {
  const last = pages.at(-1);

  if (last === undefined) {
    return;
  }

  await database.transaction("rw", writeTables(database), async () => {
    const local = await database.groups.get(groupId);

    if (local === undefined || database.generation !== generation) {
      return;
    }

    if (local.lastSeq > last.nextSeq) {
      await releaseReached(database, groupId, local.lastSeq);

      return;
    }

    await applyChangeList(
      database,
      groupId,
      pages.flatMap((page) => page.changes),
    );
    const caughtUp = await database.groups.get(groupId);
    await advanceTo(database, caughtUp ?? local, last);
  });
}

async function deleteEntities(database: LocalDatabase, groupId: string): Promise<void> {
  await Promise.all(database.entityTables().map((table) => table.where("groupId").equals(groupId).delete()));
}

async function putSnapshotPage(database: LocalDatabase, groupId: string, page: SnapshotPage): Promise<void> {
  await database.participants.bulkPut(page.participants.map((entity) => ({ groupId, id: entity.id, entity })));
  await database.categories.bulkPut(page.categories.map((entity) => ({ groupId, id: entity.id, entity })));
  await database.memberships.bulkPut(page.memberships.map((entity) => ({ groupId, id: entity.userId, entity })));
  await database.expenses.bulkPut(page.expenses.map((entity) => ({ groupId, id: entity.id, entity })));
  await database.media.bulkPut(page.media.map((entity) => ({ groupId, id: entity.id, entity })));
}

/** Makes the acknowledged mutations of a group pending again, inside the transaction of the caller. */
async function returnAcknowledged(database: LocalDatabase, groupId: string): Promise<void> {
  const outbox = new Outbox(groupId, await database.outbox.where("groupId").equals(groupId).sortBy("order"));
  outbox.returnAcknowledged();
  await database.outbox.bulkPut([...outbox.entries]);
}

/** What a snapshot may be written over. */
export interface SnapshotTarget {
  /** Generation of the database when the snapshot was asked for. */
  readonly generation: number;
  /** Whether the snapshot reloads a copy, which must still be there; otherwise it is the first load of the group. */
  readonly reload: boolean;
}

/**
 * Whether a snapshot may be written: a reload needs a copy to replace, and a first load must not move one back.
 *
 * @param lastSeq - Number of the last log entry that the snapshot reaches with the catch-up that follows it.
 */
async function mayWriteSnapshot(
  database: LocalDatabase,
  group: Group,
  lastSeq: number,
  target: SnapshotTarget,
): Promise<boolean> {
  if (database.generation !== target.generation) {
    return false;
  }

  const local = await database.groups.get(group.id);

  if (local === undefined) {
    return !target.reload;
  }

  if (target.reload) {
    return true;
  }

  // Without the Web Locks API, another tab may have loaded the group meanwhile, and caught up further.
  return local.group.userId !== group.userId || local.lastSeq <= lastSeq;
}

/**
 * Replaces the local copy of a group with its snapshot, then applies the catch-up that follows it, in one transaction.
 *
 * A snapshot that replaces a copy does not tell whether it holds the acknowledged mutations of the outbox: they are
 * pending again. Nothing is written when the copy was cleared while the snapshot was read, nor when another tab loaded
 * a later state of the group meanwhile.
 *
 * @param database - The local database.
 * @param pages - Every page of the snapshot, in order; the first one carries the group, its `seq` and its `entryId`.
 * @param changes - The catch-up from the `seq` of the first page, every page of it.
 * @param target - What the snapshot may be written over.
 * @returns Whether the snapshot was written.
 * @throws {Error} The first page of the snapshot does not carry the group.
 */
export async function replaceWithSnapshot(
  database: LocalDatabase,
  pages: readonly SnapshotPage[],
  changes: readonly ChangesPage[],
  target: SnapshotTarget,
): Promise<boolean> {
  const [first] = pages;
  const group = first?.group;

  if (first === undefined || group === undefined) {
    throw new Error("The first page of the snapshot carries no group.");
  }

  return await database.transaction("rw", writeTables(database), async () => {
    if (!(await mayWriteSnapshot(database, group, changes.at(-1)?.nextSeq ?? first.seq, target))) {
      return false;
    }

    await returnAcknowledged(database, group.id);
    await deleteEntities(database, group.id);
    await database.groups.put({ id: group.id, group, lastSeq: first.seq, lastEntryId: first.entryId });
    await Promise.all(pages.map((page) => putSnapshotPage(database, group.id, page)));
    await applyChangePages(database, group.id, changes, target.generation);

    return true;
  });
}

/** The mutations of an outbox that the server never applied, lost with it. */
export interface LostChanges {
  /** Title of the group in the copy that is removed. */
  readonly groupTitle: string;
  readonly count: number;
  /** The entities they wrote, each once. */
  readonly entities: readonly NamedEntity[];
}

/**
 * Removes the local copy of a group and its outbox.
 *
 * @returns What the server never applied, named before the copy that names it is removed; `undefined` when nothing is
 *   lost, as for a group without a copy, which has no outbox.
 */
export async function purgeGroup(database: LocalDatabase, groupId: string): Promise<LostChanges | undefined> {
  return await database.transaction("rw", writeTables(database), async () => {
    const local = await database.groups.get(groupId);
    const unsent = await database.outbox.where("groupId").equals(groupId).filter(isUnsent).sortBy("order");
    const entities = await entitiesOf(
      database,
      groupId,
      unsent.map(({ mutation }) => mutation),
    );
    await deleteEntities(database, groupId);
    await database.outbox.where("groupId").equals(groupId).delete();
    await database.groups.delete(groupId);

    return local === undefined || unsent.length === 0
      ? undefined
      : { groupTitle: local.group.title, count: unsent.length, entities };
  });
}

/**
 * Writes the version of an entity that the server sent with a conflict, which replaces the local one.
 *
 * `current` `null` means the entity is deleted: the local copy removes it too.
 *
 * @param database - The local database, inside a transaction that writes the entity tables and the groups.
 * @param groupId - The group of the entity.
 * @param target - The entity in conflict.
 * @param result - The conflict.
 */
export async function applyConflictVersion(
  database: LocalDatabase,
  groupId: string,
  target: MutationTarget,
  result: MutationResult,
): Promise<void> {
  // A possible duplicate carries another reimbursement than the one the mutation creates, under its own identifier.
  const entityId = result.current?.id ?? target.entityId;

  await applyState(database, groupId, { entity: target.entity, entityId, data: result.current });
}
