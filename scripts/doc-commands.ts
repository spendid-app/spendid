/**
 * Reads the shell commands of a documentation page, so that CI runs exactly what the page tells its readers to run.
 *
 * Every `sh` block runs, in the order of the page, unless the skip marker is on the line before it. Another shell
 * language is refused, since its block would silently not run.
 *
 * @module
 */

import { Lexer, type Token, type Tokens } from "marked";

import {
  DOC_COMMANDS_DOWNLOAD_PATTERN,
  DOC_COMMANDS_LANGUAGE,
  DOC_COMMANDS_REFUSED_LANGUAGES,
  DOC_COMMANDS_SKIP_MARKER,
} from "./config";

/** End marker of the heredoc that prints a block before it runs. */
const ECHO_END = "END_OF_COMMANDS";

function isCode(token: Token): token is Tokens.Code {
  return token.type === "code";
}

function isList(token: Token): token is Tokens.List {
  return token.type === "list";
}

/** Language of a fenced block, without what VitePress allows after it, such as a `[title]` or `{1,2}`. */
function languageOf(code: Tokens.Code): string {
  return /^[a-z]*/i.exec(code.lang ?? "")?.[0] ?? "";
}

function isRunnable(code: Tokens.Code): boolean {
  const language = languageOf(code);

  if (DOC_COMMANDS_REFUSED_LANGUAGES.includes(language)) {
    throw new Error(`A block is fenced as ${language}: fence the commands of the page as ${DOC_COMMANDS_LANGUAGE}.`);
  }

  return language === DOC_COMMANDS_LANGUAGE;
}

function childrenOf(token: Token): Token[][] {
  if (isList(token)) {
    return token.items.map((item) => item.tokens);
  }

  return "tokens" in token && token.tokens ? [token.tokens] : [];
}

function collectBlocks(tokens: readonly Token[], blocks: string[]): void {
  let previous: Token | undefined;

  for (const token of tokens) {
    if (token.type === "space") {
      continue;
    }

    if (isCode(token)) {
      if (isRunnable(token) && previous?.raw.trim() !== DOC_COMMANDS_SKIP_MARKER) {
        blocks.push(token.text);
      }
    } else {
      for (const children of childrenOf(token)) {
        collectBlocks(children, blocks);
      }
    }

    previous = token;
  }
}

/**
 * Lists the commands of a Markdown page that CI runs.
 *
 * @param markdown - Source of the page.
 * @returns The content of each block to run, in the order of the page.
 * @throws {Error} A block is fenced with another shell language than the one that runs.
 */
export function readCommandBlocks(markdown: string): string[] {
  const blocks: string[] = [];

  collectBlocks(new Lexer().lex(markdown), blocks);

  return blocks;
}

/**
 * Joins command blocks into one Bash script that stops at the first failing command.
 *
 * One shell runs every block, so that a `cd` or a variable carries to the blocks after it, as for a reader. Each block
 * is printed as written, before its variables are expanded, so that a generated secret stays out of the output.
 *
 * @param blocks - Blocks returned by {@link readCommandBlocks}.
 * @returns The script.
 */
export function toShellScript(blocks: readonly string[]): string {
  const steps = blocks.map((block, index) =>
    [
      `printf '\\n--- Commands %s of %s\\n' ${index + 1} ${blocks.length}`,
      `cat <<'${ECHO_END}'`,
      block,
      ECHO_END,
      block,
    ].join("\n"),
  );

  return ["set -euo pipefail", ...steps, ""].join("\n");
}

/**
 * Makes a script read the files of the repository from a folder, where the page downloads them from GitHub.
 *
 * @param script - Script returned by {@link toShellScript}.
 * @param repositoryUrl - `file:` URL of the folder that holds the repository, ending with a slash.
 * @returns The script, whose download commands are otherwise unchanged.
 */
export function readFilesFrom(script: string, repositoryUrl: string): string {
  return script.replaceAll(DOC_COMMANDS_DOWNLOAD_PATTERN, () => repositoryUrl);
}
