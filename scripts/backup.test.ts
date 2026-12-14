import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const DOCKER_DIR = join(import.meta.dir, "..", "docker");
const BACKUPS = "backups";

let folder: string;

/** The script with its fixed paths made relative, since GNU tar reads "C:" as a remote host. */
async function relocatedScript(): Promise<string> {
  const script = await Bun.file(join(DOCKER_DIR, "backup.sh")).text();

  return script
    .replace('BACKUP_DIR="/backups"', `BACKUP_DIR="${BACKUPS}"`)
    .replace('STORAGE_DIR_RECORD="/data/storage-dir"', 'STORAGE_DIR_RECORD="data/storage-dir"')
    .replace('DEFAULT_STORAGE_DIR="/data/media"', 'DEFAULT_STORAGE_DIR="data/media"');
}

/** Runs one backup in a temporary folder; the database is stood in for, only the media matter here. */
async function runBackup(): Promise<number> {
  writeFileSync(join(folder, "backup.sh"), await relocatedScript());
  writeFileSync(join(folder, "pg_dump"), "#!/bin/sh\n", { mode: 0o755 });

  const run = Bun.spawn(["sh", "-c", 'PATH="$PWD:$PATH" sh backup.sh once'], {
    cwd: folder,
    env: { ...process.env, DATABASE_URL: "postgres://unused", DATABASE_URL_FILE: "" },
    stdout: "ignore",
    stderr: "ignore",
  });

  return await run.exited;
}

/** Writes the record that the server leaves of its media folder. */
function record(storageDir: string): void {
  writeFileSync(join(folder, "data", "storage-dir"), storageDir);
}

function addPhoto(...path: string[]): void {
  mkdirSync(join(folder, ...path), { recursive: true });
  writeFileSync(join(folder, ...path, "receipt.webp"), "photo");
}

async function archivedFiles(): Promise<string> {
  const [backup = ""] = readdirSync(join(folder, BACKUPS));
  const list = Bun.spawn(["tar", "-tf", `${BACKUPS}/${backup}/media.tar`], { cwd: folder });

  return await new Response(list.stdout).text();
}

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "spendid-backup-"));
  mkdirSync(join(folder, BACKUPS));
  mkdirSync(join(folder, "data"));
});

afterEach(() => {
  rmSync(folder, { recursive: true, force: true });
});

async function expectNoBackup(): Promise<void> {
  expect(await runBackup()).toBe(1);
  expect(readdirSync(join(folder, BACKUPS))).toEqual([]);
}

describe("backup.sh", () => {
  test("archives the media folder that the server recorded", async () => {
    addPhoto("data", "media");
    addPhoto("data", "photos");
    record("data/photos");

    expect(await runBackup()).toBe(0);
    expect(await archivedFiles()).toContain("photos/receipt.webp");
    expect(await archivedFiles()).not.toContain("media/");
  });

  test("fails when the server recorded no media folder", async () => {
    addPhoto("data", "media");

    await expectNoBackup();
  });

  test("fails when the recorded folder is missing", async () => {
    record("data/photos");

    await expectNoBackup();
  });

  test("fails when the recorded folder is outside of the data volume", async () => {
    addPhoto("elsewhere");
    record("elsewhere");

    await expectNoBackup();
  });

  test("archives an empty folder when the default storage folder does not exist yet", async () => {
    record("data/media");

    expect(await runBackup()).toBe(0);
    expect(await archivedFiles()).toContain("media/");
  });
});

describe("the Compose files", () => {
  test.each(["compose.yaml", "compose.minimal.yaml"])(
    "of %s have the server record its media folder, and give the backup service no setting of the server",
    async (name) => {
      const compose = Bun.YAML.parse(await Bun.file(join(DOCKER_DIR, name)).text());

      expect(compose).toMatchObject({
        services: {
          spendid: { environment: { STORAGE_DIR_RECORD: "/data/storage-dir" } },
          backup: { env_file: "backup.env" },
        },
      });
    },
  );
});
