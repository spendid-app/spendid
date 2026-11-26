/**
 * Checks that the tool-specific instruction files only point to `AGENTS.md` or to a playbook.
 *
 * `AGENTS.md` is the single source of instructions for agents. `CLAUDE.md`, `GEMINI.md`, the
 * Cursor rule and the Copilot instructions must hold nothing but a reference to it. Each playbook
 * of `docs/dev/playbooks/` has a Claude Code skill that holds nothing but its name, a description
 * and a reference to the playbook, and every skill has its playbook.
 *
 * @module
 */

import type { Dirent } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { PLAYBOOK_DIRECTORY, SKILL_DIRECTORY, SKILL_FILE } from "./config";

/** Path of the single source of instructions, relative to the repository root. */
export const AGENTS_FILE = "AGENTS.md";

/** A pointer file and the only content it may hold. */
export type PointerSpec = {
  /** Path relative to the repository root, with forward slashes. */
  readonly path: string;
  /** Exact expected content, without the trailing newline. */
  readonly expected: string;
};

type FileSpec = {
  readonly path: string;
  readonly expected: string | undefined;
};

/**
 * Why a file failed the check.
 *
 * It does not exist, it holds more than a reference, or it is a skill whose playbook does not exist.
 */
export type PointerProblemReason = "missing" | "diverges" | "orphan";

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

async function readIfExists(root: string, path: string): Promise<string | undefined> {
  try {
    return await readFile(join(root, path), "utf8");
  } catch {
    return undefined;
  }
}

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

/** Extension of a playbook file. */
const PLAYBOOK_EXTENSION = ".md";

/** Line of a skill's front matter that holds its description, which is the only free text of a skill. */
const SKILL_DESCRIPTION_LINE = /^description: (\S.*)$/m;

/**
 * Builds the only content a skill may hold: its name, its description and a reference to its playbook.
 *
 * @param name - Name of the playbook and of the skill folder.
 * @param description - One-line description that Claude Code shows to choose the skill.
 * @returns The expected content of `SKILL.md`, without the trailing newline.
 */
export function skillPointer(name: string, description: string): string {
  return [
    "---",
    `name: ${name}`,
    `description: ${description}`,
    "---",
    "",
    `# ${name}`,
    "",
    `Follow \`${PLAYBOOK_DIRECTORY}/${name}${PLAYBOOK_EXTENSION}\`.`,
  ].join("\n");
}

/**
 * Path of the skill of a playbook.
 *
 * @param name - Name of the playbook.
 * @returns The path of its `SKILL.md`, relative to the repository root.
 */
export function skillPath(name: string): string {
  return `${SKILL_DIRECTORY}/${name}/${SKILL_FILE}`;
}

async function listEntries(directory: string): Promise<Dirent[]> {
  try {
    return await readdir(directory, { withFileTypes: true });
  } catch {
    return [];
  }
}

async function listPlaybooks(root: string): Promise<string[]> {
  const entries = await listEntries(join(root, PLAYBOOK_DIRECTORY));

  return entries
    .filter((entry) => entry.isFile() && entry.name.endsWith(PLAYBOOK_EXTENSION))
    .map((entry) => entry.name.slice(0, -PLAYBOOK_EXTENSION.length));
}

async function listSkills(root: string): Promise<string[]> {
  const entries = await listEntries(join(root, SKILL_DIRECTORY));

  return entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name);
}

async function checkSkill(root: string, name: string): Promise<PointerProblem | undefined> {
  const path = skillPath(name);
  const content = await readIfExists(root, path);

  if (content === undefined) {
    return {
      path,
      reason: "missing",
    };
  }

  const normalized = normalize(content);
  const description = SKILL_DESCRIPTION_LINE.exec(normalized)?.[1];

  if (description === undefined || normalized !== skillPointer(name, description)) {
    return {
      path,
      reason: "diverges",
    };
  }

  return undefined;
}

/**
 * Lists the playbooks without a valid skill, and the skills without a playbook.
 *
 * @param root - Repository root.
 * @returns The problems found, empty when every playbook has exactly its skill.
 */
export async function findSkillProblems(root: string): Promise<PointerProblem[]> {
  const [playbooks, skills] = await Promise.all([listPlaybooks(root), listSkills(root)]);
  const checks = await Promise.all(playbooks.map((name) => checkSkill(root, name)));
  const orphans: PointerProblem[] = skills
    .filter((name) => !playbooks.includes(name))
    .map((name) => ({
      path: skillPath(name),
      reason: "orphan",
    }));

  return [...checks.filter((problem) => problem !== undefined), ...orphans];
}

/**
 * Runs the check on the repository and reports the result on the standard streams.
 *
 * @param root - Repository root.
 * @returns The process exit code: 0 when every pointer and every skill is valid, 1 otherwise.
 */
export async function main(root: string): Promise<number> {
  const [pointerProblems, skillProblems] = await Promise.all([findPointerProblems(root), findSkillProblems(root)]);

  for (const problem of [...pointerProblems, ...skillProblems]) {
    process.stderr.write(`${problem.path}: ${problem.reason}.\n`);
  }

  if (pointerProblems.length > 0) {
    process.stderr.write(`Pointer files must only reference ${AGENTS_FILE}.\n`);
  }

  if (skillProblems.length > 0) {
    process.stderr.write(`Every playbook of ${PLAYBOOK_DIRECTORY} needs a skill that only references it.\n`);
  }

  if (pointerProblems.length > 0 || skillProblems.length > 0) {
    return 1;
  }

  process.stdout.write(`Pointer files are in sync with ${AGENTS_FILE}, and every playbook has its skill.\n`);

  return 0;
}

if (import.meta.main) {
  process.exit(await main(join(import.meta.dir, "..")));
}
