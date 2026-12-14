import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, writeFileSync, readFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { sql } from "kysely";
import { migrateToLatest } from "../src/db/migrator";
import { SECRET_KEY_MIN_BYTES } from "../src/utils/vars";
import { createAccountsApp, signUpAccount } from "./accounts";
import { DATABASE_KINDS, openEmptyDatabase } from "./db/databases";
import type { TestDatabase } from "./db/databases";
import { REQUIRED_VARS, withRequiredVars } from "./required-vars";

const ENTRY_POINT = fileURLToPath(new URL("../src/index.ts", import.meta.url));

/** Longest wait for a server that refuses to start, which exits as soon as it has read its variables. */
const STARTUP_TIMEOUT_MS = 10_000;

/** Longest wait for a server that migrates an empty database, then listens. */
const LISTEN_TIMEOUT_MS = 30_000;

/** Line the server logs once it listens, after its migrations. */
const LISTENING = "The server listens on port";

/** Line the server logs once its migrations are applied. */
const MIGRATED = "The database schema is up to date.";

/** Line the server logs when its migrations cannot be applied. */
const MIGRATION_REFUSED = "The server cannot start: the migrations of the database cannot be applied.";

/** Line the server logs when it cannot open the database. */
const DATABASE_REFUSED = "The server cannot start: the database of DATABASE_URL cannot be opened.";

/** Fingerprint that no migration file has. */
const FOREIGN_FINGERPRINT = "0".repeat(64);

type StartupResult = {
  readonly exitCode: number | null;
  readonly output: string;
};

/** Runs the server with exactly the given variables: `--no-env-file` keeps a local `.env` out of the test. */
async function startServer(env: NodeJS.ProcessEnv): Promise<StartupResult> {
  const child = Bun.spawn([process.execPath, "--no-env-file", ENTRY_POINT], {
    env,
    stdout: "pipe",
    stderr: "pipe",
    timeout: STARTUP_TIMEOUT_MS,
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);

  return { exitCode, output: stdout + stderr };
}

type MigrationRow = {
  readonly name: string;
};

/** Output of a server, read until a line shows up. */
type ServerOutput = {
  readonly text: string;
  readonly found: boolean;
};

/** A port that nothing listens on now, taken from the system and released at once. */
function freePort(): number {
  const listener = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data(): void {} } });
  const { port } = listener;

  listener.stop(true);

  return port;
}

async function readUntil(stream: ReadableStream<Uint8Array>, expected: string): Promise<ServerOutput> {
  const decoder = new TextDecoder();
  let text = "";

  for await (const chunk of stream) {
    text += decoder.decode(chunk, { stream: true });

    if (text.includes(expected)) {
      return { text, found: true };
    }
  }

  return { text, found: false };
}

/** The `sqlite:` URL of a file, without the drive letter on Windows, as `.env.example` writes its own. */
function driveLessSqliteUrl(path: string): string {
  return pathToFileURL(path).href.replace(/^file:\/\/\/(?:[A-Za-z]:\/)?/, "sqlite:///");
}

function temporaryFolder(): string {
  return mkdtempSync(join(tmpdir(), "spendid-startup-"));
}

/** Runs the server until it listens, then stops it: the test never sends it a request. */
async function startUntilListening(
  env: NodeJS.ProcessEnv,
  workingFolder: string = process.cwd(),
): Promise<ServerOutput> {
  const child = Bun.spawn([process.execPath, "--no-env-file", ENTRY_POINT], {
    cwd: workingFolder,
    env,
    stdout: "pipe",
    stderr: "pipe",
    timeout: LISTEN_TIMEOUT_MS,
  });
  const output = await readUntil(child.stdout, LISTENING);

  child.kill();
  await child.exited;

  return { text: output.text + (await new Response(child.stderr).text()), found: output.found };
}

describe("server startup", () => {
  test("refuses to start without SECRET_KEY, with a log line naming it", async () => {
    const { SECRET_KEY: _secretKey, ...env } = REQUIRED_VARS;
    const { exitCode, output } = await startServer(env);

    expect(exitCode).toBe(1);
    expect(output).toContain("The server cannot start.");
    expect(output).toContain("SECRET_KEY");
  });

  test("refuses to start with a SECRET_KEY shorter than 32 bytes", async () => {
    const shortKey = "k".repeat(SECRET_KEY_MIN_BYTES - 1);
    const { exitCode, output } = await startServer(withRequiredVars({ SECRET_KEY: shortKey }));

    expect(exitCode).toBe(1);
    expect(output).toContain("SECRET_KEY must be at least 32 bytes long.");
    expect(output).not.toContain(shortKey);
  });
});

describe("SQLite database file at server startup", () => {
  test(
    "starts on a URL without a drive letter, creating the missing folders of the file",
    async () => {
      const folder = temporaryFolder();
      const path = join(folder, "missing", "nested", "spendid.db");
      const env = withRequiredVars({
        DATABASE_URL: driveLessSqliteUrl(path),
        PORT: String(freePort()),
        STORAGE_DIR: folder,
      });

      // Windows takes such a path on the drive of the working folder.
      const { text, found } = await startUntilListening(env, folder);

      expect(found ? LISTENING : text).toBe(LISTENING);
      expect(existsSync(path)).toBe(true);
    },
    LISTEN_TIMEOUT_MS,
  );

  test("refuses a URL that names no file, with a log line naming DATABASE_URL", async () => {
    const { exitCode, output } = await startServer(withRequiredVars({ DATABASE_URL: "sqlite:spendid.db" }));

    expect(exitCode).toBe(1);
    expect(output).toContain("The server cannot start.");
    expect(output).toContain("DATABASE_URL must name a SQLite file by an absolute path");
  });

  test("refuses a file that cannot be opened, with a log line naming DATABASE_URL", async () => {
    const plainFile = join(temporaryFolder(), "plain-file");

    writeFileSync(plainFile, "");

    const url = pathToFileURL(join(plainFile, "spendid.db")).href.replace(/^file:/, "sqlite:");
    const { exitCode, output } = await startServer(withRequiredVars({ DATABASE_URL: url }));

    expect(exitCode).toBe(1);
    expect(output).toContain(DATABASE_REFUSED);
  });
});

describe("record of the media folder at server startup", () => {
  test(
    "writes the absolute path of STORAGE_DIR into STORAGE_DIR_RECORD before it listens",
    async () => {
      const folder = temporaryFolder();
      const recordPath = join(folder, "storage-dir");
      const env = withRequiredVars({
        DATABASE_URL: driveLessSqliteUrl(join(folder, "spendid.db")),
        PORT: String(freePort()),
        STORAGE_DIR: "photos",
        STORAGE_DIR_RECORD: recordPath,
      });
      const { text, found } = await startUntilListening(env, folder);

      expect(found ? LISTENING : text).toBe(LISTENING);
      expect(readFileSync(recordPath, "utf8")).toBe(join(realpathSync(folder), "photos"));
    },
    LISTEN_TIMEOUT_MS,
  );
});

describe.each(DATABASE_KINDS)("migrations at server startup on %s", (kind) => {
  let database: TestDatabase;

  function serverEnv(): NodeJS.ProcessEnv {
    return withRequiredVars({ DATABASE_URL: database.url, PORT: String(freePort()), STORAGE_DIR: temporaryFolder() });
  }

  async function tableNames(): Promise<string[]> {
    const tables = await database.db.introspection.getTables();

    return tables.map((table) => table.name);
  }

  beforeEach(async () => {
    database = await openEmptyDatabase(kind);
  });

  afterEach(async () => {
    await database.destroy();
  });

  test(
    "applies the migrations of an empty database before it listens, so that a request finds its tables",
    async () => {
      const { text, found } = await startUntilListening(serverEnv());
      const owner = await signUpAccount(createAccountsApp(database), database, "Owner");

      expect(found).toBe(true);
      expect(text.indexOf(MIGRATED)).toBeGreaterThan(-1);
      expect(text.indexOf(MIGRATED)).toBeLessThan(text.indexOf(LISTENING));
      expect(owner.token).not.toBe("");
    },
    LISTEN_TIMEOUT_MS,
  );

  test(
    "lets two servers start at once on an empty database, each migration applied once",
    async () => {
      const outputs = await Promise.all([startUntilListening(serverEnv()), startUntilListening(serverEnv())]);
      const { rows } = await sql<MigrationRow>`select name from kysely_migration`.execute(database.db);

      expect(outputs.map((output) => (output.found ? LISTENING : output.text))).toEqual([LISTENING, LISTENING]);
      expect(rows).toEqual([{ name: "0001_init" }]);
    },
    LISTEN_TIMEOUT_MS,
  );

  test(
    "refuses to start once an applied migration was modified",
    async () => {
      await migrateToLatest(database);
      await sql`update migration_fingerprints set fingerprint = ${FOREIGN_FINGERPRINT}`.execute(database.db);

      const { exitCode, output } = await startServer(serverEnv());

      expect(exitCode).toBe(1);
      expect(output).toContain(MIGRATION_REFUSED);
      expect(output).toContain("The migration 0001_init was modified after it was applied");
      expect(output).not.toContain(LISTENING);
    },
    LISTEN_TIMEOUT_MS,
  );

  test(
    "refuses to start when a migration fails, and leaves none of its tables behind",
    async () => {
      await database.db.schema.createTable("users").addColumn("id", "text").execute();

      const { exitCode, output } = await startServer(serverEnv());

      expect(exitCode).toBe(1);
      expect(output).toContain(MIGRATION_REFUSED);
      expect(output).not.toContain(LISTENING);
      expect(await tableNames()).not.toContain("groups");
    },
    LISTEN_TIMEOUT_MS,
  );
});
