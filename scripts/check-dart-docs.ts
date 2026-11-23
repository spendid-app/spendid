/**
 * Checks that every Dart doc comment (`///`) starts with a one-sentence summary alone on its line.
 *
 * The same rule as `spendid/comment-summary` for TypeScript and Vue, which oxlint cannot apply to Dart files. The
 * scanned folders, the skipped ones and the maximum length are declared in `config.ts`.
 *
 * @module
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

import { type CommentProblemReason, describeCommentProblem, findCommentProblem, findDartDocComments } from "./comments";
import {
  COMMENT_SUMMARY_MAX_LENGTH,
  DART_DIRECTORIES,
  DART_EXTENSION,
  DART_GENERATED_SUFFIXES,
  DART_IGNORED_DIRECTORIES,
  REPO_ROOT,
} from "./config";

/** A Dart doc comment that breaks the rule. */
export type DartDocProblem = {
  /** File of the comment, relative to the checked root, with forward slashes. */
  readonly file: string;
  /** Line of the problem, starting at 1. */
  readonly line: number;
  readonly reason: CommentProblemReason;
};

/**
 * Tells whether a file is a hand-written Dart file.
 *
 * @param name - Name of the file.
 * @returns `true` for a `.dart` file that no generator produced.
 */
function isCheckedDartFile(name: string): boolean {
  return name.endsWith(DART_EXTENSION) && !DART_GENERATED_SUFFIXES.some((suffix) => name.endsWith(suffix));
}

/**
 * Recursively lists the hand-written Dart files under a directory, skipping caches, builds and native projects.
 *
 * @param directory - Absolute path of the directory to scan.
 * @returns Absolute paths of the Dart files found, sorted.
 */
function listDartFiles(directory: string): string[] {
  const files: string[] = [];

  for (const entry of readdirSync(directory, {
    withFileTypes: true,
  })) {
    const path = join(directory, entry.name);

    if (entry.isDirectory()) {
      if (!DART_IGNORED_DIRECTORIES.includes(entry.name)) {
        files.push(...listDartFiles(path));
      }
    } else if (isCheckedDartFile(entry.name)) {
      files.push(path);
    }
  }

  return files.toSorted();
}

/**
 * Collects the Dart files to check in the configured directories that exist.
 *
 * @param root - Repository root.
 * @param directories - Directories to scan, relative to the root.
 * @returns Absolute paths of the files to check.
 */
export function collectDartFiles(root: string, directories: readonly string[] = DART_DIRECTORIES): string[] {
  return directories
    .map((directory) => join(root, directory))
    .filter((path) => existsSync(path))
    .flatMap((path) => listDartFiles(path));
}

/**
 * Lists the doc comments of a Dart source that break the rule.
 *
 * @param file - Name of the file, written in each problem.
 * @param source - Content of the file.
 * @returns The problems found, in source order.
 */
export function findDartDocProblems(file: string, source: string): DartDocProblem[] {
  const problems: DartDocProblem[] = [];

  for (const comment of findDartDocComments(source)) {
    const problem = findCommentProblem(comment.lines, COMMENT_SUMMARY_MAX_LENGTH);

    if (problem !== undefined) {
      problems.push({
        file,
        line: comment.line + problem.line,
        reason: problem.reason,
      });
    }
  }

  return problems;
}

/**
 * Runs the check on the Dart files of a root and reports the result on the standard streams.
 *
 * @param root - Repository root.
 * @param directories - Directories to scan, relative to the root.
 * @returns The process exit code: 0 when every doc comment follows the rule, 1 otherwise.
 */
export function main(root: string, directories: readonly string[] = DART_DIRECTORIES): number {
  const files = collectDartFiles(root, directories);
  const problems = files.flatMap((path) =>
    findDartDocProblems(relative(root, path).replaceAll("\\", "/"), readFileSync(path, "utf8")),
  );

  for (const problem of problems) {
    process.stderr.write(
      `${problem.file}:${problem.line}: ${describeCommentProblem(problem.reason, COMMENT_SUMMARY_MAX_LENGTH)}\n`,
    );
  }

  if (problems.length > 0) {
    process.stderr.write(`${problems.length} Dart doc comment(s) break the summary rule.\n`);

    return 1;
  }

  process.stdout.write(`${files.length} Dart file(s) checked, every doc comment starts with a summary.\n`);

  return 0;
}

if (import.meta.main) {
  process.exit(main(REPO_ROOT));
}
