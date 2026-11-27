import { fileURLToPath } from "node:url";
import { Kysely } from "kysely";
import { createPostgresDialect } from "./dialect/postgres";
import { createSqliteDialect, SqliteBooleanPlugin } from "./dialect/sqlite";
import { createLogger } from "../utils/logger";
import { BOOLEAN_COLUMNS } from "./schema";
import { DEFAULT_POSTGRES_POOL_SIZE } from "../utils/vars";

const log = createLogger("db");

/** Database engines the server supports, named as better-auth names them. */
export type DatabaseKind = "postgres" | "sqlite";

const URL_SCHEMES: Readonly<Record<string, DatabaseKind>> = {
  "postgres:": "postgres",
  "postgresql:": "postgres",
  "sqlite:": "sqlite",
};

/** Open database: the Kysely instance and the engine behind it. */
export type OpenDatabase<Schema> = {
  /** Query builder, holding the connection pool or the SQLite connection. */
  readonly db: Kysely<Schema>;
  readonly kind: DatabaseKind;
};

/** Settings of the connection, read from the environment variables. */
export type DatabaseOptions = {
  /** Largest number of connections of the PostgreSQL pool; unused on SQLite. */
  readonly postgresPoolSize: number;
};

const DEFAULT_DATABASE_OPTIONS: DatabaseOptions = { postgresPoolSize: DEFAULT_POSTGRES_POOL_SIZE };

function databaseKind(url: string): DatabaseKind {
  const kind = URL_SCHEMES[new URL(url).protocol];

  if (kind === undefined) {
    throw new Error("The database URL must start with postgres://, postgresql:// or sqlite://.");
  }

  return kind;
}

function createKysely<Schema>(url: string, kind: DatabaseKind, options: DatabaseOptions): Kysely<Schema> {
  if (kind === "postgres") {
    return new Kysely<Schema>({ dialect: createPostgresDialect(url, options.postgresPoolSize) });
  }

  // URL refuses to switch a non-special scheme such as sqlite: to file:, so the prefix is replaced as text.
  const path = fileURLToPath(url.replace(/^sqlite:/, "file:"));

  return new Kysely<Schema>({
    dialect: createSqliteDialect(path),
    plugins: [new SqliteBooleanPlugin(Object.values(BOOLEAN_COLUMNS).flat())],
  });
}

/**
 * Opens the database a URL points to.
 *
 * The SQLite path is read as a file URL, so `sqlite:///data/spendid.db` opens `/data/spendid.db` and
 * `sqlite:///C:/data/spendid.db` opens `C:\data\spendid.db`. On SQLite, the columns of `BOOLEAN_COLUMNS` read back as
 * booleans, as they do on PostgreSQL.
 *
 * @param url - `postgres://…` or `sqlite:///path/to/file.db`.
 * @param options - Settings of the connection; the defaults of the environment variables when omitted.
 * @returns The Kysely instance and its engine; destroying the instance closes the connections.
 */
export function openDatabase<Schema>(
  url: string,
  options: DatabaseOptions = DEFAULT_DATABASE_OPTIONS,
): OpenDatabase<Schema> {
  const kind = databaseKind(url);
  const db = createKysely<Schema>(url, kind, options);

  log.debug("The database is opened.", {
    kind,
    postgresPoolSize: kind === "postgres" ? options.postgresPoolSize : null,
  });

  return {
    db,
    kind,
  };
}
