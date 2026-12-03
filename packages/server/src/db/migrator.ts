import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { Kysely } from "kysely";
import { Migrator } from "kysely/migration";
import type { Migration, MigrationResult } from "kysely/migration";
import { createLogger } from "../utils/logger";
import type { OpenDatabase } from "./database";
import { DIALECT_COLUMNS } from "./dialect/columns";
import type { DialectColumns } from "./dialect/columns";
import type { Database } from "./schema";

const log = createLogger("db");

/** Folder of the migration files of the server. */
export const MIGRATIONS_DIRECTORY = join(import.meta.dir, "..", "..", "migrations");

const MIGRATION_EXTENSION = ".ts";

const FINGERPRINT_ALGORITHM = "sha256";

const FINGERPRINT_TABLE = "migration_fingerprints";

type FingerprintSchema = {
  [FINGERPRINT_TABLE]: {
    name: string;
    fingerprint: string;
  };
};

type MigrationDefinition = {
  readonly up: (db: Kysely<unknown>, columns: DialectColumns) => Promise<void>;
};

type MigrationFile = {
  readonly name: string;
  /** Hash of the content of the file, kept when the migration is applied. */
  readonly fingerprint: string;
  readonly definition: MigrationDefinition;
};

/** Raised when a migration already applied no longer matches its file. */
export class ModifiedMigrationError extends Error {
  /** Name of the migration, its file name without the extension. */
  readonly migrationName: string;

  constructor(migrationName: string) {
    super(
      `The migration ${migrationName} was modified after it was applied: restore its file and add a new migration instead.`,
    );
    this.name = "ModifiedMigrationError";
    this.migrationName = migrationName;
  }
}

/** Raised when a command needs the schema of the code while the database still has migrations to apply. */
export class PendingMigrationError extends Error {
  /** Names of the migrations to apply, in order. */
  readonly migrationNames: readonly string[];

  constructor(migrationNames: readonly string[]) {
    super(
      `The database has migrations to apply (${migrationNames.join(", ")}): start the server, which applies them, ` +
        "then run the command again.",
    );
    this.name = "PendingMigrationError";
    this.migrationNames = migrationNames;
  }
}

function isMigrationDefinition(value: unknown): value is MigrationDefinition {
  return typeof value === "object" && value !== null && "up" in value && typeof value.up === "function";
}

async function readMigrationFile(directory: string, fileName: string): Promise<MigrationFile> {
  const path = join(directory, fileName);
  const content = await Bun.file(path).bytes();
  const definition: unknown = await import(pathToFileURL(path).href);

  if (!isMigrationDefinition(definition)) {
    throw new TypeError(`The migration file ${fileName} does not export an up function.`);
  }

  return {
    name: fileName.slice(0, -MIGRATION_EXTENSION.length),
    fingerprint: new Bun.CryptoHasher(FINGERPRINT_ALGORITHM).update(content).digest("hex"),
    definition,
  };
}

async function readMigrationFiles(directory: string): Promise<MigrationFile[]> {
  const fileNames = (await readdir(directory)).filter((fileName) => fileName.endsWith(MIGRATION_EXTENSION));

  return await Promise.all(fileNames.toSorted().map((fileName) => readMigrationFile(directory, fileName)));
}

async function readFingerprints(db: Kysely<Database & FingerprintSchema>): Promise<Map<string, string>> {
  const tables = await db.introspection.getTables();

  if (!tables.some((table) => table.name === FINGERPRINT_TABLE)) {
    return new Map();
  }

  const rows = await db.selectFrom(FINGERPRINT_TABLE).select(["name", "fingerprint"]).execute();

  return new Map(rows.map((row) => [row.name, row.fingerprint]));
}

function checkFingerprints(files: readonly MigrationFile[], applied: ReadonlyMap<string, string>): void {
  const modified = files.find((file) => (applied.get(file.name) ?? file.fingerprint) !== file.fingerprint);

  if (modified !== undefined) {
    throw new ModifiedMigrationError(modified.name);
  }
}

async function recordFingerprint(db: Kysely<FingerprintSchema>, file: MigrationFile): Promise<void> {
  await db.schema
    .createTable(FINGERPRINT_TABLE)
    .ifNotExists()
    .addColumn("name", "text", (column) => column.notNull().primaryKey())
    .addColumn("fingerprint", "text", (column) => column.notNull())
    .execute();
  await db
    .insertInto(FINGERPRINT_TABLE)
    .values({
      name: file.name,
      fingerprint: file.fingerprint,
    })
    .execute();
}

/** Kysely migration that applies a file, then records its fingerprint in the same transaction. */
function toMigration(file: MigrationFile, columns: DialectColumns): Migration {
  return {
    async up(db: Kysely<unknown>): Promise<void> {
      await file.definition.up(db, columns);
      await recordFingerprint(db.withTables<FingerprintSchema>(), file);
    },
  };
}

function createMigrator(database: OpenDatabase<Database>, files: readonly MigrationFile[]): Migrator {
  const columns = DIALECT_COLUMNS[database.kind];
  const migrations = Object.fromEntries(files.map((file) => [file.name, toMigration(file, columns)]));

  return new Migrator({
    db: database.db,
    provider: { getMigrations: () => Promise.resolve(migrations) },
  });
}

function logResults(results: readonly MigrationResult[]): void {
  for (const result of results) {
    log.debug("A migration was run.", {
      migration: result.migrationName,
      direction: result.direction,
      status: result.status,
    });
  }
}

/**
 * Applies the pending migrations of a folder with the Kysely Migrator, after checking the applied ones.
 *
 * A migration file is a `.ts` module named `NNNN_name.ts` that exports `up(db, columns)`; migrations run in the
 * order of their names. The pending migrations run in one transaction, so a failure leaves none of them behind. On
 * PostgreSQL the Migrator holds an advisory lock while it migrates, so a second instance waits, then finds nothing
 * left to apply.
 *
 * @param database - Open database to migrate.
 * @param directory - Folder of the migration files, {@link MIGRATIONS_DIRECTORY} by default.
 * @returns The migrations applied by this call, empty when the database is up to date.
 * @throws {ModifiedMigrationError} An applied migration no longer has the content it was applied with; nothing is
 * applied.
 * @throws {TypeError} A migration file does not export an `up` function.
 * @throws {Error} The error of the migration that failed, after the rollback of the pending migrations.
 */
export async function migrateToLatest(
  database: OpenDatabase<Database>,
  directory: string = MIGRATIONS_DIRECTORY,
): Promise<MigrationResult[]> {
  const files = await readMigrationFiles(directory);

  checkFingerprints(files, await readFingerprints(database.db.withTables<FingerprintSchema>()));
  log.debug("The migrations are checked.", { found: files.length });

  const { error, results = [] } = await createMigrator(database, files).migrateToLatest();

  logResults(results);

  if (error !== undefined) {
    throw error;
  }

  if (results.length === 0) {
    log.debug("The database is up to date: no migration to apply.");
  }

  return results;
}

/**
 * Checks that the database has every migration of a folder applied, unchanged, without applying anything.
 *
 * A command that runs next to the server, such as the re-encryption of the payment methods, calls it before it reads
 * the database, so that it never works on a schema that differs from the one of its code.
 *
 * @param database - Open database to check.
 * @param directory - Folder of the migration files, {@link MIGRATIONS_DIRECTORY} by default.
 * @throws {ModifiedMigrationError} An applied migration no longer has the content it was applied with.
 * @throws {PendingMigrationError} A migration of the folder is not applied yet.
 */
export async function checkMigrationsApplied(
  database: OpenDatabase<Database>,
  directory: string = MIGRATIONS_DIRECTORY,
): Promise<void> {
  const files = await readMigrationFiles(directory);

  checkFingerprints(files, await readFingerprints(database.db.withTables<FingerprintSchema>()));

  const migrations = await createMigrator(database, files).getMigrations();
  const pending = migrations.filter((migration) => migration.executedAt === undefined);

  if (pending.length > 0) {
    throw new PendingMigrationError(pending.map((migration) => migration.name));
  }
}
