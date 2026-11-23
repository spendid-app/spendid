import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { AGENTS_FILE, findPointerProblems, main, normalize, POINTERS, type PointerProblem } from "./check-agents";

const REPOSITORY_ROOT = join(import.meta.dir, "..");

let root = "";

/**
 * Writes a file under the temporary root, creating its folders.
 *
 * @param path - Path relative to the temporary root.
 * @param content - Content of the file.
 */
async function write(path: string, content: string): Promise<void> {
  await mkdir(dirname(join(root, path)), { recursive: true });
  await writeFile(join(root, path), content);
}

/** Writes `AGENTS.md` and every pointer with its expected content. */
async function writeValidRepository(): Promise<void> {
  await write(AGENTS_FILE, "# Agents\n");

  await Promise.all(POINTERS.map((pointer) => write(pointer.path, `${pointer.expected}\n`)));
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

  test("returns 0 on a valid repository", async () => {
    await writeValidRepository();

    expect(await main(root)).toBe(0);
  });
});

describe("the repository", () => {
  test("has pointers in sync with AGENTS.md", async () => {
    expect(await findPointerProblems(REPOSITORY_ROOT)).toEqual([]);
  });
});
