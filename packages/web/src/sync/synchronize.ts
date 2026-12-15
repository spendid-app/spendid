import type { Table } from "dexie";
import type { LocalDatabase } from "./database";
import { applyChangePages, applyConflictVersion, purgeGroup, replaceWithSnapshot } from "./localCopy";
import { targetOf, type QueuedMutation } from "./mutations";
import type { NoticeReporter, SyncNotice } from "./notices";
import { Outbox, type RefusedMutation } from "./outbox";
import { isGroupGone, readChangesFrom, readSnapshotFrom, sendBatch } from "./remote";
import { withGroupLock } from "./lock";

/** What a synchronization of a group ended with: the copy is current, or the group is gone for the account. */
export type SyncOutcome = "current" | "gone";

/** What a synchronization works on. */
export interface SyncContext {
  readonly database: LocalDatabase;
  readonly groupId: string;
  /** Receives the refusals of the server and the changes a gone group lost. */
  readonly report: NoticeReporter;
}

function allTables(database: LocalDatabase): Table[] {
  return [database.groups, database.outbox, ...database.entityTables()];
}

/** Reads the outbox of the group, changes it, and writes it back, inside the transaction of the caller. */
async function changeOutbox<T>({ database, groupId }: SyncContext, change: (outbox: Outbox) => T): Promise<T> {
  const entries = await database.outbox.where("groupId").equals(groupId).sortBy("order");
  const outbox = new Outbox(groupId, entries);
  const result = change(outbox);
  await database.outbox.bulkDelete([...outbox.removedOrders]);
  await database.outbox.bulkPut([...outbox.entries]);

  return result;
}

/** Name or title that a mutation gives its entity, or that the local copy holds for it. */
async function nameOf(database: LocalDatabase, groupId: string, mutation: QueuedMutation): Promise<string | null> {
  switch (mutation.type) {
    case "group.update": {
      return mutation.title ?? (await database.groups.get(groupId))?.group.title ?? null;
    }

    case "participant.upsert":
    case "category.upsert": {
      return mutation.name;
    }

    case "expense.upsert": {
      return mutation.expense.title;
    }

    case "participant.delete": {
      return (await database.participants.get([groupId, mutation.entityId]))?.entity.name ?? null;
    }

    case "category.delete": {
      return (await database.categories.get([groupId, mutation.entityId]))?.entity.name ?? null;
    }

    case "expense.delete": {
      return (await database.expenses.get([groupId, mutation.entityId]))?.entity.title ?? null;
    }

    default: {
      return null;
    }
  }
}

/** Tells the user about a refused mutation; a conflict also writes the server version in the local copy. */
async function handleRefusal(context: SyncContext, refused: RefusedMutation): Promise<SyncNotice> {
  const { database, groupId } = context;
  const { mutation, result } = refused;
  const target = targetOf(mutation, groupId);
  const name = await nameOf(database, groupId, mutation);
  const kind = result.status === "conflict" ? "conflict" : "rejected";

  if (kind === "conflict") {
    await applyConflictVersion(database, groupId, target, result);
  }

  return { kind, groupId, entity: target.entity, name, code: result.code };
}

async function handleRefusals(context: SyncContext, refusals: readonly RefusedMutation[]): Promise<SyncNotice[]> {
  const [refused, ...rest] = refusals;

  if (refused === undefined) {
    return [];
  }

  return [await handleRefusal(context, refused), ...(await handleRefusals(context, rest))];
}

/**
 * Sends the pending mutations of the outbox, batch after batch, until none is pending.
 *
 * When a batch gets no answer, its mutations are pending again, unchanged, and the failure is thrown: the next
 * synchronization sends them again under the same identifiers, which the server applies once.
 */
async function sendOutbox(context: SyncContext): Promise<void> {
  const { database, groupId } = context;
  const batch = await database.transaction("rw", database.outbox, async () =>
    changeOutbox(context, (outbox) => outbox.takeBatch()),
  );

  if (batch.length === 0) {
    return;
  }

  try {
    const results = await sendBatch(groupId, batch);
    const notices = await database.transaction("rw", allTables(database), async () => {
      const refusals = await changeOutbox(context, (outbox) => outbox.settle(results));

      return await handleRefusals(context, refusals);
    });

    for (const notice of notices) {
      context.report(notice);
    }
  } catch (error) {
    await database.transaction("rw", database.outbox, async () =>
      changeOutbox(context, (outbox) => {
        outbox.returnInflight();
      }),
    );
    throw error;
  }

  await sendOutbox(context);
}

/** Loads the snapshot of the group and the catch-up that follows it, then replaces the local copy with them. */
async function loadSnapshot({ database, groupId }: SyncContext): Promise<void> {
  const pages = await readSnapshotFrom(groupId);
  const [first] = pages;
  const changes = await readChangesFrom(groupId, first?.seq ?? 0, first?.entryId ?? null);

  if (changes.some((page) => page.resetRequired)) {
    throw new Error(`The log of the group ${groupId} was reset while its snapshot was read.`);
  }

  await replaceWithSnapshot(database, pages, changes);
}

/**
 * Brings the local copy up to date: the snapshot the first time, then the changes after the last entry it applied.
 *
 * The server may answer `resetRequired` (the log was restored from a backup, or the copy is too old): the snapshot is
 * loaded again. Pages are applied once all of them are read, so an interrupted catch-up changes nothing.
 */
async function pull(context: SyncContext): Promise<void> {
  const { database, groupId } = context;
  const local = await database.groups.get(groupId);

  if (local === undefined) {
    await loadSnapshot(context);

    return;
  }

  const pages = await readChangesFrom(groupId, local.lastSeq, local.lastEntryId);

  if (pages.some((page) => page.resetRequired)) {
    await loadSnapshot(context);

    return;
  }

  await applyChangePages(database, groupId, pages);
}

async function synchronizeLocked(context: SyncContext): Promise<SyncOutcome> {
  const { database, groupId } = context;

  try {
    // Holding the lock, no batch of this group is on its way: an inflight mutation is left from an interrupted one.
    await database.transaction("rw", database.outbox, async () =>
      changeOutbox(context, (outbox) => {
        outbox.returnInflight();
      }),
    );
    await sendOutbox(context);
    await pull(context);

    return "current";
  } catch (error) {
    if (!isGroupGone(error)) {
      throw error;
    }

    const count = await purgeGroup(database, groupId);

    if (count > 0) {
      context.report({ kind: "unsent", groupId, count });
    }

    return "gone";
  }
}

/**
 * Synchronizes a group: sends its outbox, then brings its local copy up to date.
 *
 * One synchronization of a group runs at a time; the next one waits for it. A group deleted or out of reach of the
 * account (410, 404) loses its local copy and its outbox, and the changes never sent are reported.
 *
 * @param context - The database, the group, and what receives the notices.
 * @returns Whether the copy is current or the group is gone.
 * @throws {ApiError} Another failure of a request; the outbox keeps every mutation the server did not answer.
 */
export async function synchronizeGroup(context: SyncContext): Promise<SyncOutcome> {
  return await withGroupLock(context.groupId, async () => await synchronizeLocked(context));
}
