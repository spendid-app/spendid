import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import {
  AGENTS_FILE,
  findPointerProblems,
  findSkillProblems,
  main,
  normalize,
  POINTERS,
  type PointerProblem,
  skillPath,
  skillPointer,
} from "./check-agents";
import { PLAYBOOK_DIRECTORY } from "./config";

const REPOSITORY_ROOT = join(import.meta.dir, "..");

let root = "";

async function write(path: string, content: string): Promise<void> {
  await mkdir(dirname(join(root, path)), { recursive: true });
  await writeFile(join(root, path), content);
}

async function writeValidRepository(): Promise<void> {
  await write(AGENTS_FILE, "# Agents\n");

  await Promise.all(POINTERS.map((pointer) => write(pointer.path, `${pointer.expected}\n`)));
}

const PLAYBOOK = "check";

const DESCRIPTION = "Verify a change before declaring it done.";

async function writePlaybook(name: string): Promise<void> {
  await write(`${PLAYBOOK_DIRECTORY}/${name}.md`, `# Playbook: ${name}\n`);
}

async function writePlaybookWithSkill(name: string): Promise<void> {
  await writePlaybook(name);
  await write(skillPath(name), `${skillPointer(name, DESCRIPTION)}\n`);
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "spendid-agents-"));
});

afterEach(async () => {
  await rm(root, {
    recursive: true,
    force: true,
  });
});

describe("findPointerProblems", () => {
  test("accepts pointers that only reference AGENTS.md", async () => {
    await writeValidRepository();

    expect(await findPointerProblems(root)).toEqual([]);
  });

  test("ignores line endings and trailing whitespace", async () => {
    await writeValidRepository();
    await write("CLAUDE.md", "@AGENTS.md\r\n\r\n");

    expect(await findPointerProblems(root)).toEqual([]);
  });

  test("rejects a pointer that holds content of its own", async () => {
    await writeValidRepository();
    await write("CLAUDE.md", "@AGENTS.md\n\nAlways answer in English.\n");

    const expected: PointerProblem[] = [
      {
        path: "CLAUDE.md",
        reason: "diverges",
      },
    ];

    expect(await findPointerProblems(root)).toEqual(expected);
  });

  test("rejects a pointer that does not reference AGENTS.md", async () => {
    await writeValidRepository();
    await write("GEMINI.md", "# Instructions\n\nSee the README.\n");

    const expected: PointerProblem[] = [
      {
        path: "GEMINI.md",
        reason: "diverges",
      },
    ];

    expect(await findPointerProblems(root)).toEqual(expected);
  });

  test("rejects a Cursor rule whose body drifted", async () => {
    await writeValidRepository();
    await write(".cursor/rules/agents.mdc", "---\nalwaysApply: true\n---\n\nUse tabs.\n");

    const expected: PointerProblem[] = [
      {
        path: ".cursor/rules/agents.mdc",
        reason: "diverges",
      },
    ];

    expect(await findPointerProblems(root)).toEqual(expected);
  });

  test("reports a missing pointer", async () => {
    await writeValidRepository();
    await rm(join(root, ".github/copilot-instructions.md"));

    const expected: PointerProblem[] = [
      {
        path: ".github/copilot-instructions.md",
        reason: "missing",
      },
    ];

    expect(await findPointerProblems(root)).toEqual(expected);
  });

  test("reports a missing AGENTS.md", async () => {
    await writeValidRepository();
    await rm(join(root, AGENTS_FILE));

    const expected: PointerProblem[] = [
      {
        path: AGENTS_FILE,
        reason: "missing",
      },
    ];

    expect(await findPointerProblems(root)).toEqual(expected);
  });
});

describe("findSkillProblems", () => {
  test("accepts a repository without playbooks or skills", async () => {
    expect(await findSkillProblems(root)).toEqual([]);
  });

  test("accepts playbooks whose skills only reference them", async () => {
    await writePlaybookWithSkill(PLAYBOOK);
    await writePlaybookWithSkill("review");

    expect(await findSkillProblems(root)).toEqual([]);
  });

  test("ignores line endings and trailing whitespace", async () => {
    await writePlaybook(PLAYBOOK);
    await write(skillPath(PLAYBOOK), `${skillPointer(PLAYBOOK, DESCRIPTION).replaceAll("\n", "\r\n")}\r\n\r\n`);

    expect(await findSkillProblems(root)).toEqual([]);
  });

  test("reports a playbook without a skill", async () => {
    await writePlaybook(PLAYBOOK);

    const expected: PointerProblem[] = [
      {
        path: skillPath(PLAYBOOK),
        reason: "missing",
      },
    ];

    expect(await findSkillProblems(root)).toEqual(expected);
  });

  test("rejects a skill that holds instructions of its own", async () => {
    await writePlaybook(PLAYBOOK);
    await write(skillPath(PLAYBOOK), `${skillPointer(PLAYBOOK, DESCRIPTION)}\n\nRun the tests twice.\n`);

    const expected: PointerProblem[] = [
      {
        path: skillPath(PLAYBOOK),
        reason: "diverges",
      },
    ];

    expect(await findSkillProblems(root)).toEqual(expected);
  });

  test("rejects a skill that points to another playbook", async () => {
    await writePlaybook(PLAYBOOK);
    await write(skillPath(PLAYBOOK), `${skillPointer(PLAYBOOK, DESCRIPTION).replace("check.md", "review.md")}\n`);

    const expected: PointerProblem[] = [
      {
        path: skillPath(PLAYBOOK),
        reason: "diverges",
      },
    ];

    expect(await findSkillProblems(root)).toEqual(expected);
  });

  test("rejects a skill named after another playbook", async () => {
    await writePlaybook(PLAYBOOK);
    await write(skillPath(PLAYBOOK), `${skillPointer("review", DESCRIPTION).replace("review.md", "check.md")}\n`);

    const expected: PointerProblem[] = [
      {
        path: skillPath(PLAYBOOK),
        reason: "diverges",
      },
    ];

    expect(await findSkillProblems(root)).toEqual(expected);
  });

  test("rejects a skill without a description", async () => {
    await writePlaybook(PLAYBOOK);
    await write(skillPath(PLAYBOOK), `${skillPointer(PLAYBOOK, "")}\n`);

    const expected: PointerProblem[] = [
      {
        path: skillPath(PLAYBOOK),
        reason: "diverges",
      },
    ];

    expect(await findSkillProblems(root)).toEqual(expected);
  });

  test("reports a skill whose playbook does not exist", async () => {
    await writePlaybookWithSkill(PLAYBOOK);
    await write(skillPath("release"), `${skillPointer("release", DESCRIPTION)}\n`);

    const expected: PointerProblem[] = [
      {
        path: skillPath("release"),
        reason: "orphan",
      },
    ];

    expect(await findSkillProblems(root)).toEqual(expected);
  });
});

describe("skillPointer", () => {
  test("holds the name, the description and the path of the playbook", () => {
    expect(skillPointer(PLAYBOOK, DESCRIPTION)).toBe(
      [
        "---",
        "name: check",
        `description: ${DESCRIPTION}`,
        "---",
        "",
        "# check",
        "",
        "Follow `docs/dev/playbooks/check.md`.",
      ].join("\n"),
    );
  });
});

describe("normalize", () => {
  test("converts CRLF and trims the end", () => {
    expect(normalize("a\r\nb\r\n\r\n")).toBe("a\nb");
  });
});

describe("main", () => {
  test("returns 1 when a pointer diverges", async () => {
    await writeValidRepository();
    await write("CLAUDE.md", "Own content.\n");

    expect(await main(root)).toBe(1);
  });

  test("returns 1 when a playbook has no skill", async () => {
    await writeValidRepository();
    await writePlaybook(PLAYBOOK);

    expect(await main(root)).toBe(1);
  });

  test("returns 0 on a valid repository", async () => {
    await writeValidRepository();
    await writePlaybookWithSkill(PLAYBOOK);

    expect(await main(root)).toBe(0);
  });
});

describe("the repository", () => {
  test("has pointers in sync with AGENTS.md", async () => {
    expect(await findPointerProblems(REPOSITORY_ROOT)).toEqual([]);
  });

  test("has a skill for every playbook, and no other skill", async () => {
    expect(await findSkillProblems(REPOSITORY_ROOT)).toEqual([]);
  });
});
