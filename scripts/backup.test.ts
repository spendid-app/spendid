import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const DOCKER_DIR = join(import.meta.dir, "..", "docker");
const BACKUPS = "backups";

let folder: string;

/** Runs one backup in a temporary folder; the database is stood in for, only the media matter here. */
async function runBackup(storageDir: string): Promise<number> {
  const script = await Bun.file(join(DOCKER_DIR, "backup.sh")).text();

  // Relative paths, since the script writes into a fixed folder and GNU tar reads "C:" as a remote host.
  writeFileSync(join(folder, "backup.sh"), script.replace('BACKUP_DIR="/backups"', `BACKUP_DIR="${BACKUPS}"`));
  writeFileSync(join(folder, "pg_dump"), "#!/bin/sh\n", { mode: 0o755 });

  const run = Bun.spawn(["sh", "-c", 'PATH="$PWD:$PATH" sh backup.sh once'], {
    cwd: folder,
    env: { ...process.env, DATABASE_URL: "postgres://unused", DATABASE_URL_FILE: "", STORAGE_DIR: storageDir },
    stdout: "ignore",
    stderr: "ignore",
  });

  return await run.exited;
}

async function archivedFiles(): Promise<string> {
  const [backup = ""] = readdirSync(join(folder, BACKUPS));
  const list = Bun.spawn(["tar", "-tf", `${BACKUPS}/${backup}/media.tar`], { cwd: folder });

  return await new Response(list.stdout).text();
}

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "spendid-backup-"));
  mkdirSync(join(folder, BACKUPS));
});

afterEach(() => {
  rmSync(folder, { recursive: true, force: true });
});

describe("backup.sh", () => {
  test("archives the media of a custom storage folder", async () => {
    mkdirSync(join(folder, "data", "photos"), { recursive: true });
    writeFileSync(join(folder, "data", "photos", "receipt.webp"), "photo");

    expect(await runBackup("data/photos")).toBe(0);
    expect(await archivedFiles()).toContain("photos/receipt.webp");
  });

  test("fails when a custom storage folder is missing", async () => {
    expect(await runBackup("data/photos")).toBe(1);
    expect(readdirSync(join(folder, BACKUPS))).toEqual([]);
  });

  test("archives an empty folder when the default storage folder does not exist yet", async () => {
    expect(await runBackup("")).toBe(0);
    expect(await archivedFiles()).toContain("media/");
  });
});

describe("the backup services", () => {
  test.each([
    ["compose.yaml", "complete.env"],
    ["compose.minimal.yaml", "minimal.env"],
  ])("of %s read %s, the env file of the server", async (name, serverEnv) => {
    const compose = Bun.YAML.parse(await Bun.file(join(DOCKER_DIR, name)).text());

    expect(compose).toMatchObject({
      services: { spendid: { env_file: serverEnv }, backup: { env_file: [serverEnv, "backup.env"] } },
    });
  });
});
