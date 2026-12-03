import { Database } from "bun:sqlite";
import type { SQLQueryBindings } from "bun:sqlite";
import { CompiledQuery, SqliteAdapter, SqliteDialect, SqliteDriver } from "kysely";
import type {
  DatabaseConnection,
  DialectAdapter,
  Driver,
  KyselyPlugin,
  PluginTransformQueryArgs,
  PluginTransformResultArgs,
  QueryResult,
  RootOperationNode,
  SqliteDatabase,
  SqliteDialectConfig,
  SqliteStatement,
  UnknownRow,
} from "kysely";

/**
 * Settings applied to every SQLite connection when it is opened.
 *
 * WAL lets readers work while a transaction writes, `busy_timeout` makes a writer wait for the lock instead of
 * failing at once, and foreign keys are off by default in SQLite. `busy_timeout` comes first, so that switching to WAL
 * waits too when another process opens the same new file at the same time.
 */
const SQLITE_PRAGMAS: Readonly<Record<string, string | number>> = {
  busy_timeout: 5000,
  journal_mode: "wal",
  foreign_keys: "on",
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
  override async beginTransaction(connection: DatabaseConnection): Promise<void> {
    await connection.executeQuery(CompiledQuery.raw("begin immediate"));
  }
}

/**
 * SQLite adapter that declares transactional DDL, which SQLite supports and Kysely does not declare for it.
 *
 * The Migrator then runs the pending migrations in one transaction, so a migration that fails leaves nothing behind.
 */
class TransactionalDdlSqliteAdapter extends SqliteAdapter {
  override get supportsTransactionalDdl(): boolean {
    return true;
  }
}

class ImmediateSqliteDialect extends SqliteDialect {
  readonly #config: SqliteDialectConfig;

  constructor(config: SqliteDialectConfig) {
    super(config);
    this.#config = config;
  }

  override createDriver(): Driver {
    return new ImmediateSqliteDriver(this.#config);
  }

  override createAdapter(): DialectAdapter {
    return new TransactionalDdlSqliteAdapter();
  }
}

/**
 * Kysely plugin that reads the 0 and 1 SQLite stores for a boolean back as `false` and `true`.
 *
 * It matches a column of a result row by its name alone, whatever its table or alias, and leaves any other value of
 * that column, such as `null`, as it is.
 */
export class SqliteBooleanPlugin implements KyselyPlugin {
  readonly #columns: ReadonlySet<string>;

  /** @param columns - Names of the result columns to read as booleans. */
  constructor(columns: Iterable<string>) {
    this.#columns = new Set(columns);
  }

  transformQuery(args: PluginTransformQueryArgs): RootOperationNode {
    return args.node;
  }

  transformResult(args: PluginTransformResultArgs): Promise<QueryResult<UnknownRow>> {
    return Promise.resolve({
      ...args.result,
      rows: args.result.rows.map((row) => this.#readBooleans(row)),
    });
  }

  #readBooleans(row: UnknownRow): UnknownRow {
    return Object.fromEntries(
      Object.entries(row).map(([name, value]) => [
        name,
        this.#columns.has(name) && (value === 0 || value === 1) ? value === 1 : value,
      ]),
    );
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
 * The driver passes the bindings as one array, while `bun:sqlite` declares them as separate arguments.
 *
 * The statements behave the same: only their declared types differ.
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

function isBinding(parameter: unknown): parameter is SQLQueryBindings {
  return (
    parameter === null ||
    parameter instanceof Uint8Array ||
    ["string", "number", "bigint", "boolean"].includes(typeof parameter)
  );
}

/**
 * Checks that every parameter is a value SQLite binds: a string, a number, a bigint, a boolean, null or bytes.
 *
 * @throws {TypeError} If a parameter is of another type, such as a `Date`, that the driver would store as it likes.
 */
function toBindings(parameters: ReadonlyArray<unknown>): SQLQueryBindings[] {
  const bindings = parameters.filter(isBinding);

  if (bindings.length !== parameters.length) {
    throw new TypeError("A query parameter has a type SQLite cannot bind.");
  }

  return bindings;
}
