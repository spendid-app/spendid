import { inject, type InjectionKey, type Plugin } from "vue";
import { readShownAccountWith } from "../api/account";
import type { LocalDatabase } from "../sync/database";

const LOCAL_DATABASE_KEY: InjectionKey<LocalDatabase> = Symbol("localDatabase");

/**
 * Vue plugin that gives the components the local database: the copy of the groups and their outboxes.
 *
 * The requests name the account that the database says the page shows.
 *
 * @param database - The database, opened on the IndexedDB of the browser; the tests give one of their own.
 */
export function localDatabase(database: LocalDatabase): Plugin {
  return {
    install(app): void {
      app.provide(LOCAL_DATABASE_KEY, database);
      readShownAccountWith(() => database.accountId);
    },
  };
}

/**
 * The local database of the application.
 *
 * @throws {Error} The {@link localDatabase} plugin is not installed.
 */
export function useLocalDatabase(): LocalDatabase {
  const database = inject(LOCAL_DATABASE_KEY);

  if (database === undefined) {
    throw new Error("The local database plugin is not installed.");
  }

  return database;
}
