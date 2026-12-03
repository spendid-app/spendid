import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sql } from "kysely";
import { openDatabase } from "../../src/db/database";
import {
  checkMigrationsApplied,
  migrateToLatest,
  MIGRATIONS_DIRECTORY,
  ModifiedMigrationError,
  PendingMigrationError,
} from "../../src/db/migrator";
import type { Database } from "../../src/db/schema";
import { rejectionOf } from "../rejection";
import { DATABASE_KINDS, openEmptyDatabase } from "./databases";
import type { TestDatabase } from "./databases";

const INIT_MIGRATION = "0001_init";

const CREATE_FIRST = `export async function up(db) {
  await db.schema.createTable("first").addColumn("id", "text").execute();
}
`;

const CREATE_SECOND = `export async function up(db) {
  await db.schema.createTable("second").addColumn("id", "text").execute();
}
`;

const FAIL_HALFWAY = `export async function up(db) {
  await db.schema.createTable("half").addColumn("id", "text").execute();
  throw new Error("The migration fails on purpose.");
}
`;

const NO_UP = "export const down = 1;\n";

type MigrationRow = {
  readonly name: string;
};

type FingerprintRow = {
  readonly name: string;
  readonly fingerprint: string;
};

function sha256(content: string | Buffer): string {
  return new Bun.CryptoHasher("sha256").update(content).digest("hex");
}

function migrationDirectory(files: Readonly<Record<string, string>>): string {
  const directory = mkdtempSync(join(tmpdir(), "spendid-migrations-"));

  for (const [name, content] of Object.entries(files)) {
    writeFileSync(join(directory, name), content);
  }

  return directory;
}

describe.each(DATABASE_KINDS)("migrateToLatest on %s", (kind) => {
  describe("with the migrations of the server", () => {
    let database: TestDatabase;

    beforeAll(async () => {
      database = await openEmptyDatabase(kind);
    });

    afterAll(async () => {
      await database.destroy();
    });

    test("applies them on an empty database, then has nothing left to apply", async () => {
      const first = await migrateToLatest(database);
      const second = await migrateToLatest(database);

      expect(first).toEqual(
        [INIT_MIGRATION].map((migrationName) => ({
          migrationName,
          direction: "Up",
          status: "Success",
        })),
      );
      expect(second).toEqual([]);
    });

    test("keeps the fingerprint of each applied migration", async () => {
      const { rows } = await sql<FingerprintRow>`select name, fingerprint from migration_fingerprints`.execute(
        database.db,
      );

      expect(rows.toSorted((left, right) => left.name.localeCompare(right.name))).toEqual(
        [INIT_MIGRATION].map((name) => ({
          name,
          fingerprint: sha256(readFileSync(join(MIGRATIONS_DIRECTORY, `${name}.ts`))),
        })),
      );
    });
  });

  describe("on an empty database", () => {
    let database: TestDatabase;

    beforeEach(async () => {
      database = await openEmptyDatabase(kind);
    });

    afterEach(async () => {
      await database.destroy();
    });

    // On SQLite, a process opens a file once: two instances of one process would block each other's thread.
    test.if(kind === "postgres")("two instances that migrate at once apply each migration once", async () => {
      const other = openDatabase<Database>(database.url);

      try {
        const results = await Promise.all([migrateToLatest(database), migrateToLatest(other)]);

        expect(results.map((applied) => applied.length).toSorted((left, right) => left - right)).toEqual([0, 1]);
        expect(await checkMigrationsApplied(other)).toBeUndefined();
      } finally {
        await other.db.destroy();
      }
    });

    test("is not up to date before the migrations run, then is", async () => {
      const pending = await rejectionOf(checkMigrationsApplied(database));

      expect(pending).toBeInstanceOf(PendingMigrationError);
      expect(pending).toMatchObject({ migrationNames: [INIT_MIGRATION] });

      await migrateToLatest(database);

      expect(await checkMigrationsApplied(database)).toBeUndefined();
    });
  });

  describe("with a folder of its own", () => {
    let database: TestDatabase;

    async function tableNames(): Promise<string[]> {
      const tables = await database.db.introspection.getTables();

      return tables.map((table) => table.name).toSorted();
    }

    beforeEach(async () => {
      database = await openEmptyDatabase(kind);
    });

    afterEach(async () => {
      await database.destroy();
    });

    test("refuses to migrate once an applied migration was modified, and applies nothing", async () => {
      const directory = migrationDirectory({ "0001_first.ts": CREATE_FIRST });

      await migrateToLatest(database, directory);
      writeFileSync(join(directory, "0001_first.ts"), `${CREATE_FIRST}// Edited after publication.\n`);
      writeFileSync(join(directory, "0002_second.ts"), CREATE_SECOND);

      const refusal = await rejectionOf(migrateToLatest(database, directory));

      expect(refusal).toBeInstanceOf(ModifiedMigrationError);
      expect(refusal).toMatchObject({ migrationName: "0001_first" });
      expect(await tableNames()).toEqual(["first", "migration_fingerprints"]);
    });

    test("finds a modified migration when it only checks the database", async () => {
      const directory = migrationDirectory({ "0001_first.ts": CREATE_FIRST });

      await migrateToLatest(database, directory);
      writeFileSync(
        join(directory, "0001_first.ts"),
        `${CREATE_FIRST}// Edited after publication.
`,
      );

      const refusal = await rejectionOf(checkMigrationsApplied(database, directory));

      expect(refusal).toBeInstanceOf(ModifiedMigrationError);
    });

    test("applies a new migration after the unchanged ones", async () => {
      const directory = migrationDirectory({ "0001_first.ts": CREATE_FIRST });

      await migrateToLatest(database, directory);
      writeFileSync(join(directory, "0002_second.ts"), CREATE_SECOND);

      const results = await migrateToLatest(database, directory);

      expect(results.map((result) => result.migrationName)).toEqual(["0002_second"]);
      expect(await tableNames()).toEqual(["first", "migration_fingerprints", "second"]);
    });

    test("leaves nothing behind when a migration fails halfway", async () => {
      const directory = migrationDirectory({
        "0001_first.ts": CREATE_FIRST,
        "0002_half.ts": FAIL_HALFWAY,
      });

      const failure = await rejectionOf(migrateToLatest(database, directory));
      const { rows } = await sql<MigrationRow>`select name from kysely_migration`.execute(database.db);

      expect(String(failure)).toContain("The migration fails on purpose.");
      expect(await tableNames()).toEqual([]);
      expect(rows).toEqual([]);
    });

    test("refuses a migration file without an up function", async () => {
      const directory = migrationDirectory({ "0001_no_up.ts": NO_UP });

      const refusal = await rejectionOf(migrateToLatest(database, directory));

      expect(refusal).toBeInstanceOf(TypeError);
      expect(await tableNames()).toEqual([]);
    });
  });
});
