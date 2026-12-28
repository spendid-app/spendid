/**
 * Runs the shell commands of documentation pages, each page in a throwaway folder of its own.
 *
 * Usage: `bun scripts/run-doc-commands.ts <page.md>...`. It needs Bash, and what the commands of the pages need. The
 * pages run in the order given and stop at the first failure; what the last one starts keeps running. The folder of a
 * page holds the files that the page gives its readers to create, their secrets filled in. A page that gives none, such
 * as one that builds from the sources, runs in a copy of the repository.
 *
 * @module
 */

import { randomBytes } from "node:crypto";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";

import { DOC_COMMANDS_SECRET_VARIABLES, REPO_ROOT } from "./config";
import { fillEmptyVariables, type PageFile, readCommandBlocks, readPageFiles, toShellScript } from "./doc-commands";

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

function randomSecret(): string {
  return randomBytes(32).toString("hex");
}

/** Creates the files of a page in a folder, named after the Compose project as the pages ask. */
function createPageFiles(folder: string, page: string, files: readonly PageFile[]): void {
  for (const { source, name } of files) {
    const content = readFileSync(resolve(REPO_ROOT, dirname(page), source), "utf8");

    writeFileSync(
      join(folder, basename(name)),
      fillEmptyVariables(content, DOC_COMMANDS_SECRET_VARIABLES, randomSecret),
    );
  }
}

function runInFolder(script: string, page: string, files: readonly PageFile[]): number {
  const folder = mkdtempSync(join(tmpdir(), "spendid-doc-commands-"));

  try {
    if (files.length === 0) {
      copyRepository(folder);
    } else {
      createPageFiles(folder, page, files);
    }

    const { exitCode } = Bun.spawnSync(["bash", "-c", script], {
      cwd: folder,
      stdio: ["ignore", "inherit", "inherit"],
    });

    // No exit code means that a signal ended the script before its end.
    return exitCode ?? 1;
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

/** Runs the commands of a page, and returns the exit code of the first one that fails, or 0. */
function runPage(page: string): number {
  const markdown = readFileSync(resolve(REPO_ROOT, page), "utf8");
  const blocks = readCommandBlocks(markdown);

  if (blocks.length === 0) {
    process.stderr.write(`The page ${page} has no command to run.\n`);

    return 1;
  }

  const exitCode = runInFolder(toShellScript(blocks), page, readPageFiles(markdown));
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
