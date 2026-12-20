import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { sql } from "kysely";
import type { Kysely } from "kysely";
import { openDatabase } from "../../src/db/database";
import type { DatabaseKind, OpenDatabase } from "../../src/db/database";
import type { Database } from "../../src/db/schema";
import { removeFolder, temporaryFolder } from "../support/temporary-folders";
import { readTestVars } from "../support/test-vars";

/** Engines every database test runs on. */
export const DATABASE_KINDS: readonly DatabaseKind[] = ["sqlite", "postgres"];

function sqliteUrlIn(directory: string): string {
  return pathToFileURL(join(directory, "spendid.db")).href.replace(/^file:/, "sqlite:");
}

/** Suffix every test database name ends with, so that a test can never reach another database. */
const TEST_DATABASE_SUFFIX = "_test";

/** Longest wait for the PostgreSQL backends of a closed pool to exit, before they count as left open. */
const BACKEND_EXIT_TIMEOUT_MS = 3000;

/** Pause between two checks that the backends of a closed pool have exited. */
const BACKEND_EXIT_POLL_MS = 10;

/** Empty test database with its URL, so that another process can open the same one. */
export type TestDatabase<Schema = Database> = OpenDatabase<Schema> & {
  readonly url: string;
  /**
   * Closes the pool and removes what the database left.
   *
   * A SQLite database loses the folder of its file. A PostgreSQL database is dropped once the connections of the pool
   * have ended.
   *
   * The drop never uses `with (force)`: `pool.end()` resolves before the server has closed the connections, and
   * forcing the drop at that moment makes PostgreSQL answer a connection that is still ending with a `57P01` error
   * nobody listens to, which Bun reports as an unhandled error. A connection that a test opened itself and did not
   * close is a bug of that test: it makes `destroy()` reject with the connections that are left, and the database
   * stays, so that the caller can close them and call `destroy()` again.
   *
   * @throws {Error} A connection other than the pool's is still open on the database after a few seconds.
   */
  readonly destroy: () => Promise<void>;
};

type BackendRow = {
  readonly pid: number;
  readonly application_name: string;
  readonly state: string | null;
};

function randomTestDatabaseName(): string {
  return `spendid_${crypto.randomUUID().replaceAll("-", "")}${TEST_DATABASE_SUFFIX}`;
}

function withDatabaseName(url: string, name: string): string {
  const other = new URL(url);

  other.pathname = `/${name}`;

  return other.href;
}

/**
 * Runs a statement on the server of the test URL, outside any test database.
 *
 * It connects to the database of the URL, which exists only to give access to the server.
 */
async function runAdministration(
  adminUrl: string,
  statement: (db: Kysely<unknown>) => Promise<unknown>,
): Promise<void> {
  const { db } = openDatabase<unknown>(adminUrl);

  try {
    await statement(db);
  } finally {
    await db.destroy();
  }
}

async function readOpenBackends(db: Kysely<unknown>, name: string): Promise<BackendRow[]> {
  const { rows } = await sql<BackendRow>`
    select pid, application_name, state from pg_stat_activity
    where datname = ${name} and backend_type = 'client backend'
  `.execute(db);

  return rows;
}

async function waitForBackendsToExit(db: Kysely<unknown>, name: string, deadline: number): Promise<BackendRow[]> {
  const backends = await readOpenBackends(db, name);

  if (backends.length === 0 || Date.now() >= deadline) {
    return backends;
  }

  await Bun.sleep(BACKEND_EXIT_POLL_MS);

  return await waitForBackendsToExit(db, name, deadline);
}

async function dropWhenNoBackendIsOpen(adminUrl: string, name: string): Promise<void> {
  await runAdministration(adminUrl, async (db) => {
    const backends = await waitForBackendsToExit(db, name, Date.now() + BACKEND_EXIT_TIMEOUT_MS);

    if (backends.length > 0) {
      throw new Error(
        `The test database ${name} still has ${backends.length} open connection(s) after its pool was closed: ` +
          `${JSON.stringify(backends)}. Close every connection a test opens before calling destroy().`,
      );
    }

    await sql`drop database if exists ${sql.id(name)}`.execute(db);
  });
}

async function openEmptyPostgresDatabase<Schema>(env: NodeJS.ProcessEnv): Promise<TestDatabase<Schema>> {
  const adminUrl = readTestVars(env).TEST_DATABASE_URL;
  const name = randomTestDatabaseName();
  const url = withDatabaseName(adminUrl, name);

  await runAdministration(adminUrl, (db) => sql`create database ${sql.id(name)}`.execute(db));

  const database = openDatabase<Schema>(url);
  let poolClosed: Promise<void> | undefined;

  return {
    ...database,
    url,
    destroy: async () => {
      poolClosed ??= database.db.destroy();
      await poolClosed;
      await dropWhenNoBackendIsOpen(adminUrl, name);
    },
  };
}

async function openEmptySqliteDatabase<Schema>(): Promise<TestDatabase<Schema>> {
  const directory = temporaryFolder("database");
  const url = sqliteUrlIn(directory);
  const database = openDatabase<Schema>(url);

  // Kysely closes only a connection it has used: without a query, `destroy` would leave the file open.
  await sql`select 1`.execute(database.db);

  return {
    ...database,
    url,
    destroy: async () => {
      await database.db.destroy();
      await removeFolder(directory);
    },
  };
}

/**
 * Opens an empty test database: a new SQLite file, or a new PostgreSQL database with a random name.
 *
 * The PostgreSQL database is created on the server of `TEST_DATABASE_URL`, whose own database is only the access point,
 * so that test files and test runs never share data.
 *
 * @param kind - Engine to open.
 * @param env - Environment to read `TEST_DATABASE_URL` from, `process.env` by default.
 * @returns The open database, to destroy at the end of the test file.
 * @throws {Error} The name of the database of `TEST_DATABASE_URL` does not end with `_test`.
 */
export async function openEmptyDatabase<Schema = Database>(
  kind: DatabaseKind,
  env: NodeJS.ProcessEnv = process.env,
): Promise<TestDatabase<Schema>> {
  return kind === "sqlite" ? await openEmptySqliteDatabase<Schema>() : await openEmptyPostgresDatabase<Schema>(env);
}

/**
 * Lists the tables of a test database.
 *
 * @param db - Database to introspect.
 * @returns The names of its tables, sorted.
 */
export async function readTableNames<Schema>(db: Kysely<Schema>): Promise<string[]> {
  const tables = await db.introspection.getTables();

  return tables.map((table) => table.name).toSorted();
}
