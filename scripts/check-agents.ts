/**
 * Checks that the tool-specific instruction files only point to `AGENTS.md`.
 *
 * `AGENTS.md` is the single source of instructions for agents. `CLAUDE.md`, `GEMINI.md`, the
 * Cursor rule and the Copilot instructions must hold nothing but a reference to it.
 *
 * @module
 */

import { readFile } from "node:fs/promises";
import { join } from "node:path";

/** Path of the single source of instructions, relative to the repository root. */
export const AGENTS_FILE = "AGENTS.md";

/** A pointer file and the only content it may hold. */
export type PointerSpec = {
  /** Path relative to the repository root, with forward slashes. */
  readonly path: string;
  /** Exact expected content, without the trailing newline. */
  readonly expected: string;
};

/** A file to check: its path and, when it has one, the only content it may hold. */
type FileSpec = {
  readonly path: string;
  readonly expected: string | undefined;
};

/** Why a file failed the check: it does not exist, or it holds more than a reference. */
export type PointerProblemReason = "missing" | "diverges";

/** A file that failed the check. */
export type PointerProblem = {
  readonly path: string;
  readonly reason: PointerProblemReason;
};

/** The pointer files of the repository. */
export const POINTERS: readonly PointerSpec[] = [
  {
    path: "CLAUDE.md",
    expected: `@${AGENTS_FILE}`,
  },
  {
    path: "GEMINI.md",
    expected: `@${AGENTS_FILE}`,
  },
  {
    path: ".cursor/rules/agents.mdc",
    expected: [
      "---",
      "description: Repository instructions, written in AGENTS.md.",
      "alwaysApply: true",
      "---",
      "",
      `@${AGENTS_FILE}`,
    ].join("\n"),
  },
  {
    path: ".github/copilot-instructions.md",
    expected: `The instructions for this repository are in [${AGENTS_FILE}](../${AGENTS_FILE}).`,
  },
];

/**
 * Normalizes line endings and trailing whitespace so that the check ignores them.
 *
 * @param content - Raw content of a file.
 * @returns The content with LF line endings and no trailing whitespace.
 */
export function normalize(content: string): string {
  return content.replaceAll("\r\n", "\n").trimEnd();
}

/**
 * Reads a file relative to the root, or `undefined` when it does not exist.
 *
 * @param root - Repository root.
 * @param path - Path relative to the root.
 * @returns The content of the file, or `undefined` when it cannot be read.
 */
async function readIfExists(root: string, path: string): Promise<string | undefined> {
  try {
    return await readFile(join(root, path), "utf8");
  } catch {
    return undefined;
  }
}

/**
 * Checks one file: it must exist and, when an expected content is given, match it.
 *
 * @param root - Repository root.
 * @param spec - Path and expected content (`undefined` when only the existence matters).
 * @returns The problem found, or `undefined` when the file is valid.
 */
async function checkFile(root: string, spec: FileSpec): Promise<PointerProblem | undefined> {
  const content = await readIfExists(root, spec.path);

  if (content === undefined) {
    return {
      path: spec.path,
      reason: "missing",
    };
  }

  if (spec.expected !== undefined && normalize(content) !== spec.expected) {
    return {
      path: spec.path,
      reason: "diverges",
    };
  }

  return undefined;
}

/**
 * Lists the pointer files that are missing or that hold more than a reference to `AGENTS.md`.
 *
 * @param root - Repository root.
 * @param pointers - Pointer files to check.
 * @returns The problems found, empty when every pointer is valid and `AGENTS.md` exists.
 */
export async function findPointerProblems(
  root: string,
  pointers: readonly PointerSpec[] = POINTERS,
): Promise<PointerProblem[]> {
  const checks = await Promise.all([
    checkFile(root, {
      path: AGENTS_FILE,
      expected: undefined,
    }),
    ...pointers.map((pointer) => checkFile(root, pointer)),
  ]);

  return checks.filter((problem) => problem !== undefined);
}

/**
 * Runs the check on the repository and reports the result on the standard streams.
 *
 * @param root - Repository root.
 * @returns The process exit code: 0 when every pointer is valid, 1 otherwise.
 */
export async function main(root: string): Promise<number> {
  const problems = await findPointerProblems(root);

  for (const problem of problems) {
    process.stderr.write(`${problem.path}: ${problem.reason}.\n`);
  }

  if (problems.length > 0) {
    process.stderr.write(`Pointer files must only reference ${AGENTS_FILE}.\n`);

    return 1;
  }

  process.stdout.write(`Pointer files are in sync with ${AGENTS_FILE}.\n`);

  return 0;
}

if (import.meta.main) {
  process.exit(await main(join(import.meta.dir, "..")));
}
