/**
 * Runs the shell commands of documentation pages, each page in a throwaway copy of the repository of its own.
 *
 * Usage: `bun scripts/run-doc-commands.ts <page.md>...`. It needs Bash, and what the commands of the pages need. The
 * pages run in the order given and stop at the first failure; what the last one starts keeps running. A copy keeps the
 * files that the commands change, such as env files that receive a secret, out of the working tree, and gives the pages
 * the files that they download from GitHub.
 *
 * @module
 */

import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { REPO_ROOT } from "./config";
import { readCommandBlocks, readFilesFrom, toShellScript } from "./doc-commands";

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

    const localScript = readFilesFrom(script, `${pathToFileURL(copy).href}/`);

    return Bun.spawnSync(["bash", "-c", localScript], { cwd: copy, stdio: ["ignore", "inherit", "inherit"] }).exitCode;
  } finally {
    rmSync(copy, { recursive: true, force: true });
  }
}

/** Runs the commands of a page, and returns the exit code of the first one that fails, or 0. */
function runPage(page: string): number {
  const blocks = readCommandBlocks(readFileSync(resolve(REPO_ROOT, page), "utf8"));

  if (blocks.length === 0) {
    process.stderr.write(`The page ${page} has no command to run.\n`);

    return 1;
  }

  const exitCode = runInCopy(toShellScript(blocks));
  process.stdout.write(
    exitCode === 0 ? `\nThe ${blocks.length} command blocks of ${page} ran.\n` : `\nA command of ${page} failed.\n`,
  );

  return exitCode;
}

function main(): void {
  const pages = process.argv.slice(2);

  if (pages.length === 0) {
    process.stderr.write("Give the Markdown pages whose commands to run, in order.\n");
    process.exitCode = 1;

    return;
  }

  for (const page of pages) {
    process.exitCode = runPage(page);

    if (process.exitCode !== 0) {
      return;
    }
  }
}

main();
