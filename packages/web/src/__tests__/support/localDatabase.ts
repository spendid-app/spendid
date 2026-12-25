import { Dexie } from "dexie";
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { vi } from "vitest";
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

/** Makes the browser refuse to open a database, as to a site that must not store data, and returns what allows it. */
export function refuseToOpen(): () => void {
  const opening = vi.spyOn(Dexie.dependencies.indexedDB, "open").mockImplementation(() => {
    throw new DOMException("The operation is insecure.", "SecurityError");
  });

  return () => {
    opening.mockRestore();
  };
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
  synchronize: typeof synchronizeGroup = synchronizeGroup,
): Promise<SyncOutcome> {
  return await synchronize({
    database,
    groupId,
    accountId: undefined,
    report,
    confirmAccount: async () => undefined,
  });
}

/**
 * Loads what synchronizes a group once more, as the page of another tab does.
 *
 * The two share the local database, and the locks of a browser that has a lock manager, but no variable.
 */
export async function synchronizerOfOtherTab(): Promise<typeof synchronizeGroup> {
  vi.resetModules();
  const [{ client }, { configureApiClient }, otherTab] = await Promise.all([
    import("@spendid/client"),
    import("../../api/client"),
    import("../../sync/synchronize"),
  ]);
  configureApiClient(client, window.location.origin);

  return otherTab.synchronizeGroup;
}
