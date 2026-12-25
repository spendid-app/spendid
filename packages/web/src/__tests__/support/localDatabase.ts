import { Dexie } from "dexie";
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { LocalDatabase } from "../../sync/database";
import type { NoticeReporter } from "../../sync/notices";
import { synchronizeGroup, type SyncOutcome } from "../../sync/synchronize";

/**
 * An empty local database of its own, in memory, so that no test sees what another one wrote.
 *
 * Dexie also gets an IndexedDB as its default, which jsdom lacks: its live queries run only when it has one.
 */
export function emptyLocalDatabase(): LocalDatabase {
  const indexedDB = new IDBFactory();
  Dexie.dependencies.indexedDB = indexedDB;
  Dexie.dependencies.IDBKeyRange = IDBKeyRange;

  return new LocalDatabase("spendid-test", { indexedDB, IDBKeyRange });
}

/** The local database as another tab of the browser opens it: the same content, for the account of that tab. */
export function databaseOfOtherTab(): LocalDatabase {
  return new LocalDatabase("spendid-test", Dexie.dependencies);
}

/** Synchronizes a group for the account of the session, without the check that the application makes of it. */
export async function synchronizeCopy(
  database: LocalDatabase,
  groupId: string,
  report: NoticeReporter = () => undefined,
): Promise<SyncOutcome> {
  return await synchronizeGroup({
    database,
    groupId,
    accountId: undefined,
    report,
    confirmAccount: async () => undefined,
  });
}
