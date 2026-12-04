import {
  Kysely,
  PostgresAdapter,
  PostgresIntrospector,
  PostgresQueryCompiler,
  SqliteAdapter,
  SqliteIntrospector,
  SqliteQueryCompiler,
} from "kysely";
import type { DatabaseConnection, Dialect, Driver } from "kysely";
import type { DatabaseKind, OpenDatabase } from "../../src/db/database";
import type { Database } from "../../src/db/schema";

/** Driver that never gets a connection, as one whose server is down or whose file cannot be read. */
class UnreachableDriver implements Driver {
  async init(): Promise<void> {
    // Nothing to prepare: every connection fails.
  }

  async acquireConnection(): Promise<DatabaseConnection> {
    throw new Error("The test database cannot be reached.");
  }

  async beginTransaction(): Promise<void> {
    // No connection is ever given out.
  }

  async commitTransaction(): Promise<void> {
    // No connection is ever given out.
  }

  async rollbackTransaction(): Promise<void> {
    // No connection is ever given out.
  }

  async releaseConnection(): Promise<void> {
    // No connection is ever given out.
  }

  async destroy(): Promise<void> {
    // Nothing to close.
  }
}

function unreachableDialect(kind: DatabaseKind): Dialect {
  if (kind === "postgres") {
    return {
      createAdapter: () => new PostgresAdapter(),
      createDriver: () => new UnreachableDriver(),
      createIntrospector: (db) => new PostgresIntrospector(db),
      createQueryCompiler: () => new PostgresQueryCompiler(),
    };
  }

  return {
    createAdapter: () => new SqliteAdapter(),
    createDriver: () => new UnreachableDriver(),
    createIntrospector: (db) => new SqliteIntrospector(db),
    createQueryCompiler: () => new SqliteQueryCompiler(),
  };
}

/**
 * Opens a database of an engine whose every query fails, as when its server is down or its file cannot be read.
 *
 * @param kind - Engine whose SQL the database speaks.
 */
export function openUnreachableDatabase(kind: DatabaseKind): OpenDatabase<Database> {
  return {
    db: new Kysely<Database>({ dialect: unreachableDialect(kind) }),
    kind,
  };
}
