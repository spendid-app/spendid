import { describe, expect, test } from "bun:test";
import { join } from "node:path";

import {
  blockCommentLines,
  type CommentProblem,
  type CommentProblemReason,
  describeCommentProblem,
  describePlanReference,
  type DartDocComment,
  type DartLineComment,
  findCommentProblem,
  findDartDocComments,
  findDartLineComments,
  findPlanReference,
  type PlanReferenceDefinition,
  readPlanReferenceDefinition,
} from "./comments";
import { ADR_DIRECTORY, PLAN_DIRECTORY, PLAN_REFERENCE_PATTERNS, REPO_ROOT } from "./config";

/** Maximum summary length used by the tests, small enough to write by hand. */
const MAX = 20;

describe("findCommentProblem", () => {
  test("accepts a summary alone, then details after a blank line", () => {
    expect(findCommentProblem(["", "Summary.", "", "Details.", "More details", ""], MAX)).toBeUndefined();
  });

  test("accepts a summary of exactly the maximum length", () => {
    expect(findCommentProblem([`${"a".repeat(MAX - 1)}.`], MAX)).toBeUndefined();
  });

  test("accepts a question and a comment that starts with a tag", () => {
    expect(findCommentProblem(["Why?"], MAX)).toBeUndefined();
    expect(findCommentProblem(["@type {number}"], MAX)).toBeUndefined();
  });

  test("rejects a summary one character too long", () => {
    const expected: CommentProblem = {
      reason: "too-long",
      line: 0,
    };

    expect(findCommentProblem([`${"a".repeat(MAX)}.`], MAX)).toEqual(expected);
  });

  test("rejects a summary that does not end a sentence", () => {
    const expected: CommentProblem = {
      reason: "no-period",
      line: 1,
    };

    expect(findCommentProblem(["", "Wrapped summary", "on two lines."], MAX)).toEqual(expected);
  });

  test("rejects details right after the summary", () => {
    const expected: CommentProblem = {
      reason: "no-blank-line",
      line: 2,
    };

    expect(findCommentProblem(["", "Summary.", "Details."], MAX)).toEqual(expected);
  });

  test("rejects an empty comment", () => {
    const expected: CommentProblem = {
      reason: "empty",
      line: 0,
    };

    expect(findCommentProblem(["", " "], MAX)).toEqual(expected);
  });
});

describe("blockCommentLines", () => {
  test("removes the JSDoc margin and trims every line", () => {
    expect(blockCommentLines("*\n * Summary.\n *\n *   Indented.\n ")).toEqual(["", "Summary.", "", "Indented.", ""]);
  });

  test("keeps the lines of a plain block comment", () => {
    expect(blockCommentLines(" Summary.\r\n   Details. ")).toEqual(["Summary.", "Details."]);
  });
});

describe("findDartDocComments", () => {
  test("groups consecutive doc lines and gives the line of the first one", () => {
    const source = [
      "/// Library.",
      "library;",
      "",
      "  /// Summary.",
      "  ///",
      "  /// Details.",
      "  // Not a doc.",
    ].join("\n");
    const expected: DartDocComment[] = [
      {
        line: 1,
        lines: ["Library."],
      },
      {
        line: 4,
        lines: ["Summary.", "", "Details."],
      },
    ];

    expect(findDartDocComments(source)).toEqual(expected);
  });
});

describe("describeCommentProblem", () => {
  test("writes a full sentence for every reason", () => {
    const reasons: CommentProblemReason[] = ["empty", "too-long", "no-period", "no-blank-line"];

    for (const reason of reasons) {
      expect(describeCommentProblem(reason, MAX)).toMatch(/^[A-Z].*\.$/);
    }
  });

  test("names the maximum length", () => {
    expect(describeCommentProblem("too-long", MAX)).toContain(String(MAX));
  });
});

describe("findPlanReference", () => {
  const definition: PlanReferenceDefinition = {
    directories: ["docs/dev/plan", "docs/dev/decisions"],
    fileNames: new Set(["functional.md", "schema.sql"]),
    patterns: PLAN_REFERENCE_PATTERNS,
  };

  test("finds the paths, the bare file names, the ADR numbers and file names, and the phrases", () => {
    const cases: readonly (readonly [text: string, reference: string])[] = [
      ["See `docs/dev/plan/openapi.yaml`.", "docs/dev/plan"],
      ["Decided in docs/dev/decisions/.", "docs/dev/decisions"],
      ['"Splitting" in `functional.md`.', "functional.md"],
      ["The CHECK of schema.sql.", "schema.sql"],
      ["See ADR 0004.", "ADR 0004"],
      ["See adr-12.", "adr-12"],
      ["See `0004-two-databases-kysely.md`.", "0004-two-databases-kysely.md"],
      ["As the plan says.", "the plan"],
      ["Per plan's limits.", "plan's"],
      ["From the design plan.", "design plan"],
    ];

    for (const [text, reference] of cases) {
      expect(findPlanReference(text, definition)).toBe(reference);
    }
  });

  test("accepts a comment that states the rule, a qualified path and words that only contain plan", () => {
    const texts = [
      "The admin does not adjust it: it is the same on every instance.",
      "Read `src/db/schema.sql` and `packages/fixtures/README.md`.",
      "The planned purge, a query plan, an ADR template.",
      "Format: README.md.",
    ];

    for (const text of texts) {
      expect(findPlanReference(text, definition)).toBeUndefined();
    }
  });
});

describe("readPlanReferenceDefinition", () => {
  test("lists the file names of the repository's design documents, without README.md", () => {
    const definition = readPlanReferenceDefinition(REPO_ROOT);

    expect(definition.fileNames.has("functional.md")).toBe(true);
    expect(definition.fileNames.has("README.md")).toBe(false);
    expect(definition.directories).toEqual([PLAN_DIRECTORY, ADR_DIRECTORY]);
  });

  test("lists no file name when the directory does not exist", () => {
    expect(readPlanReferenceDefinition(join(REPO_ROOT, "missing")).fileNames.size).toBe(0);
  });
});

describe("describePlanReference", () => {
  test("writes a full sentence that quotes the reference", () => {
    expect(describePlanReference("ADR 0004")).toMatch(/^[A-Z].*"ADR 0004".*\.$/);
  });
});

describe("findDartLineComments", () => {
  test("finds the // and /// lines, without their slashes", () => {
    const source = ["/// Doc.", "const a = 1; // trailing", "  // Indented.", "const b = '//';"].join("\n");
    const expected: DartLineComment[] = [
      {
        line: 1,
        text: "Doc.",
      },
      {
        line: 3,
        text: "Indented.",
      },
    ];

    expect(findDartLineComments(source)).toEqual(expected);
  });
});
