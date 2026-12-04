import { Database } from "bun:sqlite";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { runSqliteBackup } from "../src/backup-sqlite";
import { captureLogs, stopCapturingLogs } from "./logs";

const COMMAND = fileURLToPath(new URL("../src/backup-sqlite.ts", import.meta.url));

/** Longest wait for the command, which opens the database, copies it and exits. */
const COMMAND_TIMEOUT_MS = 20_000;

/** Rows written before the copy, so that copying them takes a while during which the writer goes on. */
const INITIAL_PAIRS = 20_000;

/** Pairs of rows each transaction of the writer adds. */
const PAIRS_PER_WRITE = 10;

const PAYLOAD = "x".repeat(200);

/** Permissions of a file readable and writable by its owner only. */
const OWNER_ONLY_MODE = 0o600;

/** Bits of a file mode that hold its permissions. */
const PERMISSION_BITS = 0o777;

/** Exit code and output of one run of the command. */
type CommandResult = {
  readonly exitCode: number | null;
  readonly output: string;
};

/** What a copy of the ledger holds: each transaction adds two rows whose amounts cancel out. */
type LedgerState = {
  readonly rows: number;
  readonly total: number;
};

/** First row of `PRAGMA integrity_check`: `ok` for a sound database. */
type IntegrityCheckRow = {
  readonly integrity_check: string;
};

/** Runs the command with exactly the given variables: `--no-env-file` keeps a local `.env` out of the test. */
async function runCommand(args: readonly string[], env: NodeJS.ProcessEnv): Promise<CommandResult> {
  const child = Bun.spawn([process.execPath, "--no-env-file", COMMAND, ...args], {
    env,
    stdout: "pipe",
    stderr: "pipe",
    timeout: COMMAND_TIMEOUT_MS,
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);

  return {
    exitCode,
    output: stdout + stderr,
  };
}

function sqliteUrl(path: string): string {
  return pathToFileURL(path).href.replace(/^file:/, "sqlite:");
}

function writePairs(database: Database, count: number): void {
  const insert = database.prepare("INSERT INTO ledger (amount, payload) VALUES (?, ?)");

  try {
    database.transaction(() => {
      for (let pair = 1; pair <= count; pair++) {
        insert.run(pair, PAYLOAD);
        insert.run(-pair, PAYLOAD);
      }
    })();
  } finally {
    insert.finalize();
  }
}

function readLedger(path: string): LedgerState {
  const database = new Database(path, { readonly: true });

  try {
    const row = database
      .query<LedgerState, []>("SELECT count(*) AS rows, coalesce(sum(amount), 0) AS total FROM ledger")
      .get();

    expect(row).not.toBeNull();

    return (
      row ?? {
        rows: 0,
        total: 0,
      }
    );
  } finally {
    database.close();
  }
}

function integrityCheck(path: string): string {
  const database = new Database(path, { readonly: true });

  try {
    const row = database.query<IntegrityCheckRow, []>("PRAGMA integrity_check").get();

    return row?.integrity_check ?? "no result";
  } finally {
    database.close();
  }
}

describe("SQLite backup command", () => {
  let folder: string;
  let databasePath: string;
  let database: Database;

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), "spendid-backup-"));
    databasePath = join(folder, "spendid.db");
    database = new Database(databasePath);
    database.run("PRAGMA journal_mode = wal");
    database.run("PRAGMA busy_timeout = 5000");
    database.run("CREATE TABLE ledger (id INTEGER PRIMARY KEY, amount INTEGER NOT NULL, payload TEXT NOT NULL)");
    writePairs(database, INITIAL_PAIRS);
  });

  afterEach(() => {
    stopCapturingLogs();
    database.close();
    rmSync(folder, {
      recursive: true,
      force: true,
    });
  });

  test("copies a consistent state while another connection keeps writing", async () => {
    const targetPath = join(folder, "backup.db");
    const before = readLedger(databasePath);
    const progress = { commandDone: false };
    const command = runCommand([targetPath], { DATABASE_URL: sqliteUrl(databasePath) }).finally(() => {
      progress.commandDone = true;
    });

    while (!progress.commandDone) {
      writePairs(database, PAIRS_PER_WRITE);
      // oxlint-disable-next-line no-await-in-loop -- the writer yields so that the end of the command is seen
      await Bun.sleep(1);
    }

    const result = await command;
    const after = readLedger(databasePath);
    const copy = readLedger(targetPath);

    expect(result.exitCode).toBe(0);
    expect(result.output).toContain("The SQLite database is backed up.");
    expect(integrityCheck(targetPath)).toBe("ok");
    expect(copy.total).toBe(0);
    expect(copy.rows % (2 * PAIRS_PER_WRITE)).toBe(0);
    expect(copy.rows).toBeGreaterThan(before.rows);
    expect(copy.rows).toBeLessThan(after.rows);
  });

  test.skipIf(process.platform === "win32")("writes a file that only its owner can read", () => {
    const targetPath = join(folder, "backup.db");

    expect(runSqliteBackup([targetPath], { DATABASE_URL: sqliteUrl(databasePath) })).toBe(true);
    expect(statSync(targetPath).mode & PERMISSION_BITS).toBe(OWNER_ONLY_MODE);
  });

  test("reads DATABASE_URL from DATABASE_URL_FILE, and needs no other variable", () => {
    const targetPath = join(folder, "backup.db");
    const urlFile = join(folder, "database_url");

    writeFileSync(urlFile, `${sqliteUrl(databasePath)}\n`);

    expect(runSqliteBackup([targetPath], { DATABASE_URL_FILE: urlFile })).toBe(true);
    expect(readLedger(targetPath)).toEqual(readLedger(databasePath));
  });

  test("refuses to replace a file that exists, and leaves it as it is", () => {
    const targetPath = join(folder, "backup.db");
    const logs = captureLogs("info");

    writeFileSync(targetPath, "an older backup");

    expect(runSqliteBackup([targetPath], { DATABASE_URL: sqliteUrl(databasePath) })).toBe(false);
    expect(readFileSync(targetPath, "utf8")).toBe("an older backup");
    expect(logs.lines.join("")).toContain("already exists: a backup never replaces a file.");
  });

  test("refuses a PostgreSQL database and names the tool to use", () => {
    const targetPath = join(folder, "backup.db");
    const logs = captureLogs("info");

    expect(runSqliteBackup([targetPath], { DATABASE_URL: "postgres://spendid:secret@localhost/spendid" })).toBe(false);
    expect(existsSync(targetPath)).toBe(false);
    expect(logs.lines.join("")).toContain("Back up PostgreSQL with pg_dump --format=custom.");
    expect(logs.lines.join("")).not.toContain("secret@");
  });

  test("removes its file when the database is missing, rather than copying an empty one", () => {
    const targetPath = join(folder, "backup.db");
    const logs = captureLogs("info");

    expect(runSqliteBackup([targetPath], { DATABASE_URL: sqliteUrl(join(folder, "missing.db")) })).toBe(false);
    expect(existsSync(targetPath)).toBe(false);
    expect(existsSync(join(folder, "missing.db"))).toBe(false);
    expect(logs.lines.join("")).toContain("cannot be copied.");
  });

  test("refuses a folder that does not exist", () => {
    const logs = captureLogs("info");

    expect(runSqliteBackup([join(folder, "missing", "backup.db")], { DATABASE_URL: sqliteUrl(databasePath) })).toBe(
      false,
    );
    expect(logs.lines.join("")).toContain("does not exist.");
  });

  test.each([[[]], [[""]], [["one.db", "two.db"]]])("asks for one path, given %p", (args) => {
    const logs = captureLogs("info");

    expect(runSqliteBackup(args, { DATABASE_URL: sqliteUrl(databasePath) })).toBe(false);
    expect(logs.lines.join("")).toContain("Give the path of the backup file");
  });

  test("exits with code 1 when it fails", async () => {
    const result = await runCommand([], { DATABASE_URL: sqliteUrl(databasePath) });

    expect(result.exitCode).toBe(1);
    expect(result.output).toContain("Give the path of the backup file");
  });
});
