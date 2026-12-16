import { Dexie } from "dexie";
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { LocalDatabase } from "../../sync/database";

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
