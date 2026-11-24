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

/**
 * Returns the URL of an empty SQLite file in a new temporary directory.
 *
 * @returns A `sqlite://` URL.
 */
function temporarySqliteUrl(): string {
  const directory = mkdtempSync(join(tmpdir(), "spendid-test-"));
  return pathToFileURL(join(directory, "spendid.db")).href.replace(/^file:/, "sqlite:");
}

/** Empty test database with its URL, so that another process can open the same one. */
export type TestDatabase = OpenDatabase<ExampleSchema> & {
  /** URL the database was opened from. */
  readonly url: string;
};

/**
 * Opens an empty test database: a new SQLite file, or the PostgreSQL test database with its schema dropped.
 *
 * @param kind - Engine to open.
 * @returns The open database, to destroy at the end of the test file.
 */
export async function openEmptyDatabase(kind: DatabaseKind): Promise<TestDatabase> {
  const url = kind === "sqlite" ? temporarySqliteUrl() : readTestVars().TEST_DATABASE_URL;
  const database = openDatabase<ExampleSchema>(url);

  if (kind === "postgres") {
    await sql`drop schema public cascade`.execute(database.db);
    await sql`create schema public`.execute(database.db);
  }

  return {
    ...database,
    url,
  };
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
