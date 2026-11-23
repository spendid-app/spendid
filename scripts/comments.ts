/**
 * Checks the shape of a comment: a one-sentence summary on the first line, then a blank line.
 *
 * Shared by the oxlint plugin (JSDoc and block comments of TypeScript and Vue files) and by the check of Dart doc
 * comments. It works on the text lines of a comment, markers already removed, and uses no Bun API so that oxlint
 * can load it from Node.js.
 *
 * @module
 */

/** Why a comment breaks the rule. */
export type CommentProblemReason = "empty" | "too-long" | "no-period" | "no-blank-line";

/** A comment that breaks the rule. */
export type CommentProblem = {
  readonly reason: CommentProblemReason;
  /** Index, in the lines of the comment, of the line that breaks the rule. */
  readonly line: number;
};

/** A Dart doc comment: consecutive `///` lines. */
export type DartDocComment = {
  /** Line of the first `///`, starting at 1. */
  readonly line: number;
  /** Text of each line, without the `///` marker and its following space. */
  readonly lines: readonly string[];
};

/** Characters that may end the summary sentence. */
const SENTENCE_ENDINGS: readonly string[] = [".", "?", "!"];

/** Marker of a Dart doc comment line. */
const DART_DOC_MARKER = "///";

/**
 * Describes a problem for the person who reads the diagnostic.
 *
 * @param reason - Why the comment breaks the rule.
 * @param maxLength - Maximum length of the summary.
 * @returns A full sentence that says what to change.
 */
export function describeCommentProblem(reason: CommentProblemReason, maxLength: number): string {
  switch (reason) {
    case "empty": {
      return "The comment is empty: write a one-sentence summary or remove it.";
    }

    case "too-long": {
      return `The summary on the first line of the comment is longer than ${maxLength} characters: shorten it.`;
    }

    case "no-period": {
      return "The first line of the comment must be a whole sentence ending with a period.";
    }

    case "no-blank-line": {
      return "The summary must be alone on its line: add a blank line between the summary and the details.";
    }
  }
}

/**
 * Splits the value of a block comment (the text between `/*` and `*\/`) into lines without the JSDoc `*` margin.
 *
 * @param value - Text of the comment, without its delimiters.
 * @returns The lines of the comment, each trimmed and without its leading `*`.
 */
export function blockCommentLines(value: string): string[] {
  return value.split(/\r?\n/).map((line) => {
    const text = line.trim();

    return text.startsWith("*") ? text.slice(1).trim() : text;
  });
}

/**
 * Finds the Dart doc comments of a source file.
 *
 * The scan is line based: a `///` line opens or continues a doc comment, any other line closes it. A `///` at the
 * start of a line inside a multiline string would be taken for a comment, which does not happen in practice.
 *
 * @param source - Content of a Dart file.
 * @returns The doc comments, in source order.
 */
export function findDartDocComments(source: string): DartDocComment[] {
  const comments: DartDocComment[] = [];
  let current: string[] | undefined;
  let start = 0;

  for (const [index, line] of source.split(/\r?\n/).entries()) {
    const text = line.trim();

    if (!text.startsWith(DART_DOC_MARKER)) {
      current = undefined;

      continue;
    }

    if (current === undefined) {
      current = [];
      start = index + 1;
      comments.push({
        line: start,
        lines: current,
      });
    }

    current.push(text.slice(DART_DOC_MARKER.length).trim());
  }

  return comments;
}

/**
 * Checks that a comment starts with a one-sentence summary of at most `maxLength` characters, alone on its line.
 *
 * Leading and trailing blank lines are ignored, as the `/**` and `*\/` lines of a JSDoc comment. A comment that
 * starts with a tag (`@type`, `@vite-ignore`) has no summary and is accepted.
 *
 * @param lines - Text lines of the comment, markers removed.
 * @param maxLength - Maximum length of the summary.
 * @returns The first problem found, or `undefined` when the comment follows the rule.
 */
export function findCommentProblem(lines: readonly string[], maxLength: number): CommentProblem | undefined {
  const start = lines.findIndex((line) => line.trim() !== "");

  if (start === -1) {
    return {
      reason: "empty",
      line: 0,
    };
  }

  const summary = lines[start]?.trim() ?? "";

  if (summary.startsWith("@")) {
    return undefined;
  }

  if (summary.length > maxLength) {
    return {
      reason: "too-long",
      line: start,
    };
  }

  if (!SENTENCE_ENDINGS.some((ending) => summary.endsWith(ending))) {
    return {
      reason: "no-period",
      line: start,
    };
  }

  const next = lines[start + 1];

  if (next !== undefined && next.trim() !== "") {
    return {
      reason: "no-blank-line",
      line: start + 1,
    };
  }

  return undefined;
}
