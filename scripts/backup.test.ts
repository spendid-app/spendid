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
  test("archives the media of the folder that STORAGE_DIR names", async () => {
    mkdirSync(join(folder, "data", "photos"), { recursive: true });
    writeFileSync(join(folder, "data", "photos", "receipt.webp"), "photo");

    expect(await runBackup("data/photos")).toBe(0);
    expect(await archivedFiles()).toContain("photos/receipt.webp");
  });
});

/** Database that the backup service of each Compose file must back up: the one of the server beside it. */
const BACKUP_BLOCKS = [
  { compose: "compose.minimal.yaml", block: "backup.sqlite.yaml", database: "sqlite:///data/spendid.db" },
  {
    compose: "compose.yaml",
    block: "backup.postgresql.yaml",
    database: "postgres://spendid:${POSTGRES_PASSWORD}@postgres:5432/spendid",
  },
];

/** Reads the PostgreSQL image that a file of `docker/` names, which Dependabot updates in the Compose file only. */
async function postgresImage(name: string): Promise<string | undefined> {
  return /image: (postgres:\S+)/.exec(await Bun.file(join(DOCKER_DIR, name)).text())?.[1];
}

/** Reads a Compose file as its reader writes it: with the block of the backup service pasted under `services:`. */
async function composeWithBackup(composeName: string, blockName: string): Promise<unknown> {
  const compose = await Bun.file(join(DOCKER_DIR, composeName)).text();
  const block = await Bun.file(join(DOCKER_DIR, blockName)).text();

  return Bun.YAML.parse(compose.replace("\nvolumes:\n", () => `\n${block}\nvolumes:\n  backups:\n`));
}

describe("the Compose files", () => {
  test.each(BACKUP_BLOCKS)(
    "of $compose accept the backup service of $block, which backs up the database and media of the server",
    async ({ compose, block, database }) => {
      const file = await composeWithBackup(compose, block);

      expect(file).toMatchObject({
        services: {
          spendid: { env_file: ".env", environment: { STORAGE_DIR: "/data/media" } },
          backup: { environment: { DATABASE_URL: database, STORAGE_DIR: "/data/media" } },
        },
        volumes: { backups: null, "spendid-data": null },
      });
    },
  );

  test.each(["compose.minimal.yaml", "compose.yaml"])("of %s leave no privilege to the server", async (name) => {
    expect(Bun.YAML.parse(await Bun.file(join(DOCKER_DIR, name)).text())).toMatchObject({
      services: { spendid: { cap_drop: ["ALL"], security_opt: ["no-new-privileges:true"] } },
    });
  });

  test("name the same PostgreSQL image for the database and for its backup", async () => {
    const [database, backup] = await Promise.all(["compose.yaml", "backup.postgresql.yaml"].map(postgresImage));

    expect(database).toStartWith("postgres:");
    expect(backup).toBe(database ?? "");
  });
});
