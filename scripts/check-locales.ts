/**
 * Checks the translated texts of the web client and of the server against their English source.
 *
 * A translation may leave a text out, which then falls back to English. A text it has must exist in English, say
 * something, and keep the parameters and the number of plural forms that the code relies on.
 *
 * @module
 */

import { readdirSync, readFileSync } from "node:fs";
import { extname, join, posix } from "node:path";

import { LOCALE_DIRECTORIES, REPO_ROOT, SOURCE_LOCALE_FILE } from "./config";

type MessageTree = { readonly [key: string]: string | MessageTree };

/** A translated text that breaks a rule. */
export type LocaleProblem = {
  /** Locale file at fault, relative to the repository root, with forward slashes. */
  readonly file: string;
  /** Full sentence that says what is wrong. */
  readonly message: string;
};

/** A named parameter such as `{count}`, or a literal such as `{'@'}`. */
const PARAMETER = /\{[^}]*\}/g;

/** Separator of the plural forms of vue-i18n. */
const FORM_SEPARATOR = "|";

function flatten(tree: MessageTree, prefix: string = ""): Map<string, string> {
  const texts = new Map<string, string>();

  for (const [key, value] of Object.entries(tree)) {
    const path = `${prefix}${key}`;
    const entries = typeof value === "string" ? new Map([[path, value]]) : flatten(value, `${path}.`);

    for (const [entryPath, text] of entries) {
      texts.set(entryPath, text);
    }
  }

  return texts;
}

function readTexts(root: string, file: string): Map<string, string> {
  return flatten(JSON.parse(readFileSync(join(root, file), "utf8")));
}

/** Parameters of a text, each one once, in an order that does not depend on the sentence. */
function parametersOf(text: string): string {
  return [...new Set(text.match(PARAMETER))].toSorted().join(", ") || "none";
}

function formCountOf(text: string): number {
  return text.split(FORM_SEPARATOR).length;
}

function problemOf(source: string | undefined, translation: string): string | undefined {
  if (source === undefined) {
    return "does not exist in English.";
  }

  if (translation.trim() === "") {
    return "is empty: remove the key to fall back to English.";
  }

  const [expected, actual] = [parametersOf(source), parametersOf(translation)];

  if (expected !== actual) {
    return `has other parameters than the English text (${actual} here, ${expected} there).`;
  }

  const [expectedForms, actualForms] = [formCountOf(source), formCountOf(translation)];

  if (expectedForms !== actualForms) {
    return `has another number of plural forms than the English text (${actualForms} here, ${expectedForms} there).`;
  }

  return undefined;
}

function checkFile(root: string, file: string, sources: ReadonlyMap<string, string>): LocaleProblem[] {
  return [...readTexts(root, file)].flatMap(([key, translation]): LocaleProblem[] => {
    const problem = problemOf(sources.get(key), translation);

    return problem === undefined ? [] : [{ file, message: `The text ${key} ${problem}` }];
  });
}

/**
 * Checks every translated text of the repository against its English source.
 *
 * @param root - Absolute path of the repository root.
 */
export function findLocaleProblems(root: string): LocaleProblem[] {
  return LOCALE_DIRECTORIES.flatMap((directory) => {
    const sources = readTexts(root, posix.join(directory, SOURCE_LOCALE_FILE));

    return readdirSync(join(root, directory))
      .filter((file) => extname(file) === ".json" && file !== SOURCE_LOCALE_FILE)
      .toSorted()
      .flatMap((file) => checkFile(root, posix.join(directory, file), sources));
  });
}

/**
 * Runs the check on a root and reports the result on the standard streams.
 *
 * @returns The process exit code: 0 when every translated text follows its English source, 1 otherwise.
 */
export function main(root: string): number {
  const problems = findLocaleProblems(root);

  for (const problem of problems) {
    process.stderr.write(`${problem.file}: ${problem.message}\n`);
  }

  if (problems.length > 0) {
    process.stderr.write(`${problems.length} problem(s) in the translated texts.\n`);

    return 1;
  }

  process.stdout.write("Every translated text follows its English source.\n");

  return 0;
}

if (import.meta.main) {
  process.exit(main(REPO_ROOT));
}
