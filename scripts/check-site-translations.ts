/**
 * Checks that every page of the documentation site exists in English and in French, with the same code blocks.
 *
 * A pair is two Markdown files with the same path under the two language folders. Their fenced blocks and the
 * files they include with `<<<` must match one for one and in order: a reader runs the same commands in both
 * languages. The blocks of the languages in {@link SITE_TRANSLATED_BLOCK_LANGUAGES} may differ in content only.
 *
 * @module
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { extname, join, posix } from "node:path";

import { Lexer, type Token, type Tokens } from "marked";

import {
  MARKDOWN_EXTENSION,
  REPO_ROOT,
  SITE_DOCS_DIRECTORY,
  SITE_LANGUAGES,
  SITE_TRANSLATED_BLOCK_LANGUAGES,
} from "./config";
import { walk } from "./links";

/** A page that breaks the translation rule. */
export type TranslationProblem = {
  /** Page at fault, relative to the repository root, with forward slashes. */
  readonly file: string;
  /** Full sentence that says what is wrong. */
  readonly message: string;
};

type SiteLanguage = (typeof SITE_LANGUAGES)[number];

/** A line that includes a file as a code block: the path, then the region and options, if any. */
const SNIPPET_LINE = /^\s*<<<\s+([^\s{#]+)(.*)$/;

/** Prefix of a snippet path written from the source directory of the site rather than from the page. */
const SOURCE_DIRECTORY_ALIAS = "@/";

/** Path of a page relative to the repository root. */
function repositoryPath(language: SiteLanguage, page: string): string {
  return posix.join(SITE_DOCS_DIRECTORY, language, page);
}

/** Paths of the pages of a language, relative to its folder, with forward slashes. */
function listPages(root: string, language: SiteLanguage): string[] {
  const directory = join(root, SITE_DOCS_DIRECTORY, language);

  if (!existsSync(directory)) {
    return [];
  }

  return readdirSync(directory, {
    recursive: true,
    encoding: "utf8",
  })
    .filter((path) => extname(path) === MARKDOWN_EXTENSION)
    .map((path) => path.replaceAll("\\", "/"))
    .toSorted();
}

function isFencedBlock(token: Token): token is Tokens.Code {
  return token.type === "code" && token.codeBlockStyle !== "indented";
}

function fencedBlock(token: Tokens.Code): string {
  const language = token.lang ?? "";

  return SITE_TRANSLATED_BLOCK_LANGUAGES.includes(language) ? language : `${language}\n${token.text}`;
}

/**
 * Names the file a snippet line includes from the repository root, so that two pages may write its path differently.
 */
function includedBlock(line: string, page: string): string[] {
  const [, path, options] = SNIPPET_LINE.exec(line) ?? [];

  if (path === undefined) {
    return [];
  }

  const target = path.startsWith(SOURCE_DIRECTORY_ALIAS) ? path : posix.join(posix.dirname(page), path);

  return [`<<< ${target}${options}`];
}

/** Whether the token holds a block of text, where a snippet line may be: a paragraph or the text of a list item. */
function isTextBlock(token: Token): boolean {
  return token.type === "paragraph" || (token.type === "text" && "tokens" in token && token.tokens !== undefined);
}

/**
 * Lists the code blocks a page shows, in order: its fenced blocks and the files it includes.
 *
 * @param source - Markdown of the page.
 * @param page - Path of the page relative to the repository root.
 */
function codeBlocks(source: string, page: string): string[] {
  const blocks: string[] = [];

  walk(new Lexer().lex(source), (token) => {
    if (isFencedBlock(token)) {
      blocks.push(fencedBlock(token));
    } else if (isTextBlock(token)) {
      blocks.push(...token.raw.split("\n").flatMap((line) => includedBlock(line, page)));
    }
  });

  return blocks;
}

function readCodeBlocks(root: string, path: string): string[] {
  return codeBlocks(readFileSync(join(root, path), "utf8"), path);
}

function compareCodeBlocks(root: string, page: string): TranslationProblem[] {
  const [sourceLanguage, translationLanguage] = SITE_LANGUAGES;
  const sourcePath = repositoryPath(sourceLanguage, page);
  const translationPath = repositoryPath(translationLanguage, page);
  const expected = readCodeBlocks(root, sourcePath);
  const actual = readCodeBlocks(root, translationPath);
  const length = Math.max(expected.length, actual.length);
  const index = Array.from({ length }).findIndex((_, position) => expected[position] !== actual[position]);

  if (index === -1) {
    return [];
  }

  return [
    {
      file: translationPath,
      message:
        `Code block ${index + 1} differs from ${sourcePath} ` +
        `(${actual.length} block(s) here, ${expected.length} there).`,
    },
  ];
}

function missingTranslation(page: string, present: SiteLanguage, absent: SiteLanguage): TranslationProblem {
  return {
    file: repositoryPath(present, page),
    message: `The page has no translation: ${repositoryPath(absent, page)} is missing.`,
  };
}

/**
 * Checks every page of the documentation site against its translation.
 *
 * @param root - Absolute path of the repository root.
 * @returns The pages without a translation, then the pairs whose code blocks differ.
 */
export function findTranslationProblems(root: string): TranslationProblem[] {
  const [sourceLanguage, translationLanguage] = SITE_LANGUAGES;
  const sources = new Set(listPages(root, sourceLanguage));
  const translations = new Set(listPages(root, translationLanguage));

  return [
    ...[...sources.difference(translations)].map((page) =>
      missingTranslation(page, sourceLanguage, translationLanguage),
    ),
    ...[...translations.difference(sources)].map((page) =>
      missingTranslation(page, translationLanguage, sourceLanguage),
    ),
    ...[...sources.intersection(translations)].flatMap((page) => compareCodeBlocks(root, page)),
  ];
}

/**
 * Runs the check on the site of a root and reports the result on the standard streams.
 *
 * @returns The process exit code: 0 when every page has its translation and its code blocks, 1 otherwise.
 */
export function main(root: string): number {
  const problems = findTranslationProblems(root);

  for (const problem of problems) {
    process.stderr.write(`${problem.file}: ${problem.message}\n`);
  }

  if (problems.length > 0) {
    process.stderr.write(`${problems.length} problem(s) in the translations of the site.\n`);

    return 1;
  }

  process.stdout.write("Every page of the site exists in both languages, with the same code blocks.\n");

  return 0;
}

if (import.meta.main) {
  process.exit(main(REPO_ROOT));
}
