import { fileURLToPath } from "node:url";
import { Kysely } from "kysely";
import type { Dialect } from "kysely";
import { createPostgresDialect } from "./dialect/postgres";
import { createSqliteDialect } from "./dialect/sqlite";

/** Database engines the server supports, named as better-auth names them. */
export type DatabaseKind = "postgres" | "sqlite";

/** URL schemes of the database URL, mapped to their engine. */
const URL_SCHEMES: Readonly<Record<string, DatabaseKind>> = {
  "postgres:": "postgres",
  "postgresql:": "postgres",
  "sqlite:": "sqlite",
};

/** Open database: the Kysely instance and the engine behind it. */
export type OpenDatabase<Schema> = {
  /** Query builder, holding the connection pool or the SQLite connection. */
  readonly db: Kysely<Schema>;
  /** Engine behind the instance. */
  readonly kind: DatabaseKind;
};

/**
 * Returns the engine a database URL points to.
 *
 * @param url - `postgres://…` or `sqlite:///path/to/file.db`.
 * @returns The engine.
 * @throws {Error} When the scheme is neither PostgreSQL nor SQLite.
 */
function databaseKind(url: string): DatabaseKind {
  const kind = URL_SCHEMES[new URL(url).protocol];

  if (kind === undefined) {
    throw new Error("The database URL must start with postgres://, postgresql:// or sqlite://.");
  }

  return kind;
}

/**
 * Creates the Kysely dialect of a database URL.
 *
 * @param url - `postgres://…` or `sqlite:///path/to/file.db`.
 * @param kind - Engine the URL points to.
 * @returns The dialect.
 */
function createDialect(url: string, kind: DatabaseKind): Dialect {
  if (kind === "postgres") {
    return createPostgresDialect(url);
  }

  // URL refuses to switch a non-special scheme such as sqlite: to file:, so the prefix is replaced as text.
  return createSqliteDialect(fileURLToPath(url.replace(/^sqlite:/, "file:")));
}

/**
 * Opens the database a URL points to.
 *
 * The SQLite path is read as a file URL, so `sqlite:///data/spendid.db` opens `/data/spendid.db` and
 * `sqlite:///C:/data/spendid.db` opens `C:\data\spendid.db`.
 *
 * @param url - `postgres://…` or `sqlite:///path/to/file.db`.
 * @returns The Kysely instance and its engine; destroying the instance closes the connections.
 */
export function openDatabase<Schema>(url: string): OpenDatabase<Schema> {
  const kind = databaseKind(url);

  return {
    db: new Kysely<Schema>({ dialect: createDialect(url, kind) }),
    kind,
  };
}
