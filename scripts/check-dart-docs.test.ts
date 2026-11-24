import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { collectDartFiles, type DartDocProblem, findDartDocProblems, main } from "./check-dart-docs";
import { REPO_ROOT } from "./config";

/** Directory scanned in the temporary roots. */
const DIRECTORY = "packages/app";

let root = "";

/**
 * Writes a file under the temporary root, creating its folders.
 *
 * @param path - Path relative to the temporary root.
 * @param content - Content of the file.
 */
async function write(path: string, content: string): Promise<void> {
  await mkdir(dirname(join(root, path)), {
    recursive: true,
  });
  await writeFile(join(root, path), content);
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "spendid-dart-docs-"));
});

afterEach(async () => {
  await rm(root, {
    recursive: true,
    force: true,
  });
});

describe("findDartDocProblems", () => {
  test("accepts a summary followed by a blank doc line", () => {
    expect(findDartDocProblems("a.dart", "/// Summary.\n///\n/// Details.\nconst a = 1;\n")).toEqual([]);
  });

  test("rejects a summary wrapped on two lines, at the line of the problem", () => {
    const source = "const a = 1;\n\n/// A summary that the width\n/// wrapped.\nconst b = 2;\n";
    const expected: DartDocProblem[] = [
      {
        file: "a.dart",
        line: 3,
        reason: "no-period",
      },
    ];

    expect(findDartDocProblems("a.dart", source)).toEqual(expected);
  });

  test("rejects details right after the summary", () => {
    const expected: DartDocProblem[] = [
      {
        file: "a.dart",
        line: 2,
        reason: "no-blank-line",
      },
    ];

    expect(findDartDocProblems("a.dart", "/// Summary.\n/// Details.\nconst a = 1;\n")).toEqual(expected);
  });

  test("ignores the summary rule in regular comments", () => {
    expect(findDartDocProblems("a.dart", "// a regular\n// comment\nconst a = 1;\n")).toEqual([]);
  });

  test("rejects a doc or a regular comment that cites the design documents", () => {
    const source = "/// Summary.\n///\n/// See ADR 0004.\nconst a = 1;\n\n// As in `functional.md`.\nconst b = 2;\n";
    const expected: DartDocProblem[] = [
      {
        file: "a.dart",
        line: 3,
        reason: "plan-reference",
        reference: "ADR 0004",
      },
      {
        file: "a.dart",
        line: 6,
        reason: "plan-reference",
        reference: "functional.md",
      },
    ];

    expect(findDartDocProblems("a.dart", source)).toEqual(expected);
  });

  test("accepts comments that state their rule", () => {
    expect(findDartDocProblems("a.dart", "/// Summary.\n///\n/// One currency per group.\n// Plain.\n")).toEqual([]);
  });
});

describe("collectDartFiles", () => {
  test("skips generated files and folders, caches, builds and native projects", async () => {
    await write(`${DIRECTORY}/lib/a.dart`, "");
    await write(`${DIRECTORY}/lib/a.g.dart`, "");
    await write(`${DIRECTORY}/.dart_tool/b.dart`, "");
    await write(`${DIRECTORY}/build/c.dart`, "");
    await write(`${DIRECTORY}/android/d.dart`, "");
    await write(`${DIRECTORY}/lib/src/generated/f.dart`, "");
    await write(`${DIRECTORY}/lib/e.txt`, "");

    expect(collectDartFiles(root, [DIRECTORY, "missing"])).toEqual([join(root, DIRECTORY, "lib", "a.dart")]);
  });
});

describe("main", () => {
  test("returns 1 when a doc comment breaks the rule", async () => {
    await write(`${DIRECTORY}/lib/a.dart`, "/// Summary\nconst a = 1;\n");

    expect(main(root, [DIRECTORY])).toBe(1);
  });

  test("returns 1 when a comment cites the design documents", async () => {
    await write(`${DIRECTORY}/lib/a.dart`, "// See docs/dev/plan.\nconst a = 1;\n");

    expect(main(root, [DIRECTORY])).toBe(1);
  });

  test("returns 0 when every doc comment follows the rule", async () => {
    await write(`${DIRECTORY}/lib/a.dart`, "/// Summary.\nconst a = 1;\n");

    expect(main(root, [DIRECTORY])).toBe(0);
  });
});

describe("the repository", () => {
  test("has Dart doc comments that follow the rule", () => {
    expect(main(REPO_ROOT)).toBe(0);
  });
});
