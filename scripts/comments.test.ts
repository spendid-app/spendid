import { describe, expect, test } from "bun:test";

import {
  blockCommentLines,
  type CommentProblem,
  type CommentProblemReason,
  describeCommentProblem,
  type DartDocComment,
  findCommentProblem,
  findDartDocComments,
} from "./comments";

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
