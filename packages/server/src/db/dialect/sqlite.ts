import { Database } from "bun:sqlite";
import type { SQLQueryBindings } from "bun:sqlite";
import { CompiledQuery, SqliteDialect, SqliteDriver } from "kysely";
import type { DatabaseConnection, Driver, SqliteDatabase, SqliteDialectConfig, SqliteStatement } from "kysely";

/**
 * Settings applied to every SQLite connection when it is opened.
 *
 * WAL lets readers work while a transaction writes, `busy_timeout` makes a writer wait for the lock instead of
 * failing at once, and foreign keys are off by default in SQLite.
 */
const SQLITE_PRAGMAS: Readonly<Record<string, string | number>> = {
  journal_mode: "wal",
  foreign_keys: "on",
  busy_timeout: 5000,
  synchronous: "normal",
};

/**
 * SQLite driver whose transactions start with `BEGIN IMMEDIATE`.
 *
 * A plain `BEGIN` takes the write lock only at the first write: a transaction that reads first then cannot
 * upgrade its lock while another connection writes, and fails with `SQLITE_BUSY` without waiting.
 * `BEGIN IMMEDIATE` takes the write lock at once, so `busy_timeout` applies and writers queue up.
 */
class ImmediateSqliteDriver extends SqliteDriver {
  /**
   * Starts a transaction holding the write lock.
   *
   * @param connection - Connection the transaction runs on.
   */
  override async beginTransaction(connection: DatabaseConnection): Promise<void> {
    await connection.executeQuery(CompiledQuery.raw("begin immediate"));
  }
}

/** Kysely SQLite dialect on `bun:sqlite` whose transactions hold the write lock from their start. */
class ImmediateSqliteDialect extends SqliteDialect {
  readonly #config: SqliteDialectConfig;

  /**
   * Creates the dialect.
   *
   * @param config - Kysely SQLite configuration, holding the open database.
   */
  constructor(config: SqliteDialectConfig) {
    super(config);
    this.#config = config;
  }

  /**
   * Creates the driver that starts transactions with `BEGIN IMMEDIATE`.
   *
   * @returns The driver.
   */
  override createDriver(): Driver {
    return new ImmediateSqliteDriver(this.#config);
  }
}

/**
 * Opens a SQLite file with `bun:sqlite` and returns its Kysely dialect.
 *
 * The process must open each file once: `bun:sqlite` is synchronous, so a second connection waiting for the write
 * lock would block the event loop, and with it the transaction that holds the lock. Kysely already serializes the
 * queries of its single connection.
 *
 * @param path - Path of the database file, created if missing.
 * @returns The dialect, which owns the connection and closes it when Kysely is destroyed.
 */
export function createSqliteDialect(path: string): SqliteDialect {
  const database = new Database(path, {
    create: true,
    strict: true,
  });

  for (const [name, value] of Object.entries(SQLITE_PRAGMAS)) {
    database.run(`pragma ${name} = ${value}`);
  }

  return new ImmediateSqliteDialect({ database: toKyselyDatabase(database) });
}

/**
 * Exposes a `bun:sqlite` database through the interface the Kysely SQLite driver calls.
 *
 * The driver passes the bindings as one array, while `bun:sqlite` declares them as separate arguments; the
 * statements behave the same, only their declared types differ.
 *
 * @param database - Open `bun:sqlite` database.
 * @returns The same database, typed for Kysely.
 */
function toKyselyDatabase(database: Database): SqliteDatabase {
  return {
    close(): void {
      database.close();
    },
    prepare(query: string): SqliteStatement {
      const statement = database.prepare<unknown, SQLQueryBindings[]>(query);

      return {
        reader: statement.reader,
        all: (parameters) => statement.all(...toBindings(parameters)),
        run: (parameters) => statement.run(...toBindings(parameters)),
        iterate: (parameters) => statement.iterate(...toBindings(parameters)),
      };
    },
  };
}

/**
 * Types the parameters of a Kysely query as `bun:sqlite` bindings.
 *
 * Kysely only passes values it can bind: strings, numbers, bigints, booleans, null and byte arrays.
 *
 * @param parameters - Parameters of the compiled query.
 * @returns The same values, as bindings.
 */
function toBindings(parameters: ReadonlyArray<unknown>): SQLQueryBindings[] {
  return parameters as SQLQueryBindings[];
}
