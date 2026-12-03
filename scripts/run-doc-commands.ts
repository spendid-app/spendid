/**
 * Runs the shell commands of a documentation page in a throwaway copy of the repository.
 *
 * Usage: `bun scripts/run-doc-commands.ts <page.md>`. It needs Bash, and what the commands of the page need. The copy
 * keeps the files they change, such as env files that receive a secret, out of the working tree.
 *
 * @module
 */

import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { REPO_ROOT } from "./config";
import { readCommandBlocks, toShellScript } from "./doc-commands";

/** Copies the files that git tracks or would track, so that nothing ignored, such as a local `.env`, comes along. */
function copyRepository(destination: string): void {
  const listing = Bun.spawnSync(["git", "ls-files", "-z", "--cached", "--others", "--exclude-standard"], {
    cwd: REPO_ROOT,
  });

  if (!listing.success) {
    throw new Error("The files of the repository could not be listed by git.");
  }

  for (const file of listing.stdout.toString().split("\0")) {
    const source = join(REPO_ROOT, file);

    if (file !== "" && existsSync(source)) {
      cpSync(source, join(destination, file));
    }
  }
}

function runInCopy(script: string): number {
  const copy = mkdtempSync(join(tmpdir(), "spendid-doc-commands-"));

  try {
    copyRepository(copy);

    return Bun.spawnSync(["bash", "-c", script], {
      cwd: copy,
      stdio: ["ignore", "inherit", "inherit"],
    }).exitCode;
  } finally {
    rmSync(copy, {
      recursive: true,
      force: true,
    });
  }
}

function main(): void {
  const page = process.argv[2];

  if (page === undefined) {
    process.stderr.write("Give the Markdown page whose commands to run.\n");
    process.exitCode = 1;

    return;
  }

  const blocks = readCommandBlocks(readFileSync(resolve(REPO_ROOT, page), "utf8"));

  if (blocks.length === 0) {
    process.stderr.write(`The page ${page} has no command to run.\n`);
    process.exitCode = 1;

    return;
  }

  process.exitCode = runInCopy(toShellScript(blocks));
  process.stdout.write(
    process.exitCode === 0
      ? `\nThe ${blocks.length} command blocks of ${page} ran.\n`
      : `\nA command of ${page} failed.\n`,
  );
}

main();
