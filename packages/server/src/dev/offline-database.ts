import { DummyDriver, Kysely, SqliteAdapter, SqliteIntrospector, SqliteQueryCompiler } from "kysely";
import type { DatabaseIntrospector, Dialect, DialectAdapter, Driver, QueryCompiler } from "kysely";
import type { OpenDatabase } from "../db/database";
import type { Database } from "../db/schema";

const offlineDialect: Dialect = {
  createAdapter(): DialectAdapter {
    return new SqliteAdapter();
  },
  createDriver(): Driver {
    return new DummyDriver();
  },
  createIntrospector(db: Kysely<unknown>): DatabaseIntrospector {
    return new SqliteIntrospector(db);
  },
  createQueryCompiler(): QueryCompiler {
    return new SqliteQueryCompiler();
  },
};

/**
 * Creates a database that never connects: a query compiles and reads no row.
 *
 * It lets the application be built, its routes declared and its OpenAPI document served, where no database runs.
 *
 * @returns A database of the SQLite kind with no file behind it.
 */
export function openOfflineDatabase(): OpenDatabase<Database> {
  return {
    db: new Kysely<Database>({ dialect: offlineDialect }),
    kind: "sqlite",
  };
}
