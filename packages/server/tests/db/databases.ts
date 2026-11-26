import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { sql } from "kysely";
import { Migrator } from "kysely/migration";
import type { Kysely } from "kysely";
import type { MigrationResult } from "kysely/migration";
import { openDatabase } from "../../src/db/database";
import type { DatabaseKind, OpenDatabase } from "../../src/db/database";
import { readTestVars } from "../../src/utils/vars";
import { exampleMigration } from "./example-schema";
import type { ExampleSchema } from "./example-schema";

/** Engines every database test runs on. */
export const DATABASE_KINDS: readonly DatabaseKind[] = ["sqlite", "postgres"];

/** Name the example migration is recorded under. */
export const EXAMPLE_MIGRATION_NAME = "0001_example";

function temporarySqliteUrl(): string {
  const directory = mkdtempSync(join(tmpdir(), "spendid-test-"));
  return pathToFileURL(join(directory, "spendid.db")).href.replace(/^file:/, "sqlite:");
}

/** Suffix every test database name ends with, so that a test can never reach another database. */
const TEST_DATABASE_SUFFIX = "_test";

/** Empty test database with its URL, so that another process can open the same one. */
export type TestDatabase = OpenDatabase<ExampleSchema> & {
  readonly url: string;
  /** Closes the connections, then drops the PostgreSQL database. */
  readonly destroy: () => Promise<void>;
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

async function openEmptyPostgresDatabase(env: NodeJS.ProcessEnv): Promise<TestDatabase> {
  const adminUrl = readTestVars(env).TEST_DATABASE_URL;
  const name = randomTestDatabaseName();
  const url = withDatabaseName(adminUrl, name);

  await runAdministration(adminUrl, (db) => sql`create database ${sql.id(name)}`.execute(db));

  const database = openDatabase<ExampleSchema>(url);

  return {
    ...database,
    url,
    destroy: async () => {
      await database.db.destroy();
      await runAdministration(adminUrl, (db) => sql`drop database if exists ${sql.id(name)} with (force)`.execute(db));
    },
  };
}

function openEmptySqliteDatabase(): TestDatabase {
  const url = temporarySqliteUrl();
  const database = openDatabase<ExampleSchema>(url);

  return {
    ...database,
    url,
    destroy: () => database.db.destroy(),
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
export async function openEmptyDatabase(
  kind: DatabaseKind,
  env: NodeJS.ProcessEnv = process.env,
): Promise<TestDatabase> {
  return kind === "sqlite" ? openEmptySqliteDatabase() : await openEmptyPostgresDatabase(env);
}

/**
 * Applies the example migration with the Kysely Migrator.
 *
 * @param db - Database to migrate.
 * @returns The migrations applied by this call.
 * @throws {Error} The error of the migration that failed.
 */
export async function migrateToLatest(db: Kysely<ExampleSchema>): Promise<MigrationResult[]> {
  const migrator = new Migrator({
    db,
    provider: {
      getMigrations: async () => ({ [EXAMPLE_MIGRATION_NAME]: exampleMigration }),
    },
  });
  const { error, results = [] } = await migrator.migrateToLatest();

  if (error !== undefined) {
    throw error;
  }

  return results;
}
