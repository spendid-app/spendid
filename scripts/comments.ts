/**
 * Checks the comments: a one-sentence summary on the first line, and no reference to the design documents.
 *
 * Shared by the oxlint plugin (comments of TypeScript and Vue files) and by the check of Dart comments. It works on
 * the text of a comment, markers already removed, and uses no Bun API so that oxlint can load it from Node.js.
 *
 * @module
 */

import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { ADR_DIRECTORY, PLAN_DIRECTORY, PLAN_REFERENCE_IGNORED_FILES, PLAN_REFERENCE_PATTERNS } from "./config.ts";

/** What counts as a reference to the design documents in a comment. */
export type PlanReferenceDefinition = {
  /** Directories whose path is a reference, relative to the repository root, with forward slashes. */
  readonly directories: readonly string[];
  /** File names of the design documents that are a reference even without their directory. */
  readonly fileNames: ReadonlySet<string>;
  /** Phrases and numbers that are a reference. */
  readonly patterns: readonly RegExp[];
};

/** A file name that no directory precedes: matches `name.ext` alone, not the one of `dir/name.ext`. */
const BARE_FILE_NAME = /(?<![\w./-])[\w-]+\.[a-z]+\b/g;

/**
 * Reads what counts as a reference: the configured directories and patterns, and the file names found on disk.
 *
 * @param root - Repository root.
 * @returns The definition used by the oxlint plugin and by the check of Dart comments.
 */
export function readPlanReferenceDefinition(root: string): PlanReferenceDefinition {
  const directory = join(root, PLAN_DIRECTORY);
  const fileNames = existsSync(directory)
    ? readdirSync(directory, {
        withFileTypes: true,
      })
        .filter((entry) => entry.isFile() && !PLAN_REFERENCE_IGNORED_FILES.includes(entry.name))
        .map((entry) => entry.name)
    : [];

  return {
    directories: [PLAN_DIRECTORY, ADR_DIRECTORY],
    fileNames: new Set(fileNames),
    patterns: PLAN_REFERENCE_PATTERNS,
  };
}

/**
 * Finds the first reference to the design documents in the text of a comment.
 *
 * @param text - Text of the comment.
 * @param definition - What counts as a reference.
 * @returns The reference as written in the comment, or `undefined` when the comment cites none.
 */
export function findPlanReference(text: string, definition: PlanReferenceDefinition): string | undefined {
  const directory = definition.directories.find((path) => text.includes(path));

  if (directory !== undefined) {
    return directory;
  }

  const fileName = text.match(BARE_FILE_NAME)?.find((name) => definition.fileNames.has(name));

  if (fileName !== undefined) {
    return fileName;
  }

  return definition.patterns.map((pattern) => pattern.exec(text)?.[0]).find((match) => match !== undefined);
}

/**
 * Describes a reference for the person who reads the diagnostic.
 *
 * @param reference - The reference, as written in the comment.
 * @returns A full sentence that says what to change.
 */
export function describePlanReference(reference: string): string {
  return `The comment cites the design documents ("${reference}"): state the rule in plain words or remove it.`;
}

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

/** A Dart comment line: a `//` or `///` line. */
export type DartLineComment = {
  /** Line of the comment, starting at 1. */
  readonly line: number;
  /** Text of the comment, without its slashes and the spaces around it. */
  readonly text: string;
};

/** Characters that may end the summary sentence. */
const SENTENCE_ENDINGS: readonly string[] = [".", "?", "!"];

/** Marker of a Dart doc comment line. */
const DART_DOC_MARKER = "///";

/** Marker of a Dart line comment, which also starts a doc comment. */
const DART_LINE_COMMENT_MARKER = "//";

/**
 * Finds the lines of a Dart source that are comments: `//` and `///` lines.
 *
 * Only the lines that start with the marker count: a comment after code on the same line, or a `/* *\/` block, is
 * not found. Like {@link findDartDocComments}, a line of a multiline string that starts with `//` would be taken for a
 * comment.
 *
 * @param source - Content of a Dart file.
 * @returns The comment lines, in source order.
 */
export function findDartLineComments(source: string): DartLineComment[] {
  return source.split(/\r?\n/).flatMap((line, index) => {
    const text = line.trim();

    return text.startsWith(DART_LINE_COMMENT_MARKER)
      ? [
          {
            line: index + 1,
            text: text.replace(/^\/+/, "").trim(),
          },
        ]
      : [];
  });
}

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
