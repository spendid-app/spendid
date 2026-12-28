/**
 * Checks the texts of the web client and of the server, written as ICU messages.
 *
 * A translation may leave a text out, which then falls back to English. A text it has must exist in English, say
 * something, parse, keep the arguments that the code gives and vary with them as English does, with no empty branch
 * and no brace shown as it is. The server replaces `{name}` placeholders and nothing else.
 *
 * @module
 */

import { readdirSync, readFileSync } from "node:fs";
import { basename, extname, join, posix } from "node:path";

import {
  isArgumentElement,
  isLiteralElement,
  isPluralElement,
  isPoundElement,
  isSelectElement,
  isTagElement,
  parse,
  type MessageFormatElement,
  type PluralElement,
} from "@formatjs/icu-messageformat-parser";

import { LOCALE_DIRECTORIES, REPO_ROOT, SERVER_LOCALE_DIRECTORY, SOURCE_LOCALE_FILE } from "./config";

type MessageTree = { readonly [key: string]: string | MessageTree };

/** A text that breaks a rule. */
export type LocaleProblem = {
  /** Locale file at fault, relative to the repository root, with forward slashes. */
  readonly file: string;
  /** Full sentence that says what is wrong. */
  readonly message: string;
};

/** A parsed text, or why it does not parse. */
type ParsedText = { readonly elements: MessageFormatElement[] } | { readonly error: string };

/** What a locale file is checked against. */
type FileRules = {
  readonly locale: string;
  readonly isServer: boolean;
};

/** A forced count of a plural, such as `=0`. */
const EXACT_COUNT = /^=\d+$/u;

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

function parseText(text: string): ParsedText {
  try {
    return { elements: parse(text, { ignoreTag: true }) };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}

/** Every element of a message, those inside the branches of its plurals and selects included. */
function allElements(elements: readonly MessageFormatElement[]): MessageFormatElement[] {
  return elements.flatMap((element) => {
    if (isPluralElement(element) || isSelectElement(element)) {
      return [element, ...Object.values(element.options).flatMap((option) => allElements(option.value))];
    }

    return [element];
  });
}

/** Arguments of a message, each one once, with how the message varies with it, in a stable order. */
function argumentsOf(elements: readonly MessageFormatElement[]): string {
  const kinds = new Map<string, string>();

  for (const element of allElements(elements)) {
    if (isLiteralElement(element) || isPoundElement(element) || isTagElement(element)) {
      continue;
    }

    const kind = isPluralElement(element) ? " (plural)" : isSelectElement(element) ? " (select)" : "";

    kinds.set(element.value, kind || (kinds.get(element.value) ?? ""));
  }

  return (
    [...kinds]
      .map(([name, kind]) => `${name}${kind}`)
      .toSorted()
      .join(", ") || "none"
  );
}

function hasEmptyBranch(element: MessageFormatElement): boolean {
  if (!isPluralElement(element) && !isSelectElement(element)) {
    return false;
  }

  return Object.values(element.options).some(({ value }) =>
    value.every((part) => isLiteralElement(part) && part.value.trim() === ""),
  );
}

/** Whether a plural shows a `#` as written: a straight apostrophe before it quotes it, so it gives no number. */
function hasQuotedNumberSign(element: MessageFormatElement): boolean {
  if (!isPluralElement(element)) {
    return false;
  }

  return Object.values(element.options).some(({ value }) =>
    allElements(value).some((part) => isLiteralElement(part) && part.value.includes("#")),
  );
}

/** A branch that no count would ever choose in a locale, such as `zero` in French. */
function unusedCategoryOf(element: PluralElement, locale: string): string | undefined {
  const type = element.pluralType ?? "cardinal";
  const categories: readonly string[] = new Intl.PluralRules(locale, { type }).resolvedOptions().pluralCategories;

  return Object.keys(element.options).find((name) => !EXACT_COUNT.test(name) && !categories.includes(name));
}

/** What is wrong with a parsed text on its own. */
function syntaxProblemOf(elements: readonly MessageFormatElement[], rules: FileRules): string | undefined {
  const every = allElements(elements);

  if (rules.isServer && !every.every((element) => isLiteralElement(element) || isArgumentElement(element))) {
    return "uses more than {name} placeholders, which are all that the server reads.";
  }

  if (every.some((element) => isLiteralElement(element) && /[{}]/u.test(element.value))) {
    return "has a brace that belongs to no argument, and would be shown.";
  }

  if (every.some(hasEmptyBranch)) {
    return "has an empty branch, which would show nothing.";
  }

  if (every.some(hasQuotedNumberSign)) {
    return "shows a # as written instead of the number: a straight apostrophe quotes it, write ’ in its place.";
  }

  for (const element of every.filter(isPluralElement)) {
    const category = unusedCategoryOf(element, rules.locale);

    if (category !== undefined) {
      return `has the plural category ${category}, which ${rules.locale} never chooses: write =0 for zero.`;
    }
  }

  return undefined;
}

function sourceProblemOf(source: string, rules: FileRules): string | undefined {
  const parsed = parseText(source);

  return "error" in parsed ? `is not a valid ICU message (${parsed.error}).` : syntaxProblemOf(parsed.elements, rules);
}

function translationProblemOf(source: string | undefined, translation: string, rules: FileRules): string | undefined {
  if (source === undefined) {
    return "does not exist in English.";
  }

  if (translation.trim() === "") {
    return "is empty: remove the key to fall back to English.";
  }

  const parsed = parseText(translation);

  if ("error" in parsed) {
    return `is not a valid ICU message (${parsed.error}).`;
  }

  const problem = syntaxProblemOf(parsed.elements, rules);
  const english = parseText(source);

  if (problem !== undefined || "error" in english) {
    return problem;
  }

  const [expected, actual] = [argumentsOf(english.elements), argumentsOf(parsed.elements)];

  if (expected !== actual) {
    return `has other arguments than the English text (${actual} here, ${expected} there).`;
  }

  return undefined;
}

function checkFile(root: string, directory: string, file: string): LocaleProblem[] {
  const path = posix.join(directory, file);
  const rules = { locale: basename(file, extname(file)), isServer: directory === SERVER_LOCALE_DIRECTORY };
  const sources = readTexts(root, posix.join(directory, SOURCE_LOCALE_FILE));

  return [...readTexts(root, path)].flatMap(([key, text]): LocaleProblem[] => {
    const problem =
      file === SOURCE_LOCALE_FILE ? sourceProblemOf(text, rules) : translationProblemOf(sources.get(key), text, rules);

    return problem === undefined ? [] : [{ file: path, message: `The text ${key} ${problem}` }];
  });
}

/**
 * Checks every text of the locale files of the repository, the translated ones against their English source.
 *
 * @param root - Absolute path of the repository root.
 */
export function findLocaleProblems(root: string): LocaleProblem[] {
  return LOCALE_DIRECTORIES.flatMap((directory) =>
    readdirSync(join(root, directory))
      .filter((file) => extname(file) === ".json")
      .toSorted()
      .flatMap((file) => checkFile(root, directory, file)),
  );
}

/**
 * Runs the check on a root and reports the result on the standard streams.
 *
 * @returns The process exit code: 0 when every text follows the rules, 1 otherwise.
 */
export function main(root: string): number {
  const problems = findLocaleProblems(root);

  for (const problem of problems) {
    process.stderr.write(`${problem.file}: ${problem.message}\n`);
  }

  if (problems.length > 0) {
    process.stderr.write(`${problems.length} problem(s) in the texts of the locale files.\n`);

    return 1;
  }

  process.stdout.write("Every translated text follows its English source.\n");

  return 0;
}

if (import.meta.main) {
  process.exit(main(REPO_ROOT));
}
