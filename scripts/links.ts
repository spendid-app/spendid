import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, extname, join, relative, resolve } from "node:path";

import GithubSlugger from "github-slugger";
import { Lexer, type Token, type Tokens } from "marked";

import { MARKDOWN_DIRECTORIES, MARKDOWN_EXTENSION, MARKDOWN_IGNORED_FILES, MARKDOWN_ROOT_FILES } from "./config";

/** A broken relative link found in a Markdown file. */
export type LinkProblem = {
  /** Markdown file containing the link, relative to the checked root. */
  file: string;
  /** Link destination as written in the source. */
  href: string;
  /** Human-readable explanation of what is wrong. */
  reason: string;
};

/** Matches destinations with a URI scheme (`https:`, `mailto:`...) or a protocol-relative prefix. */
const EXTERNAL_HREF = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i;

/** Matches explicit `id` and `name` attributes of inline or block HTML. */
const HTML_ANCHOR = /\b(?:id|name)=["']([^"']+)["']/gi;

/**
 * Recursively lists the Markdown files under a directory.
 *
 * @param directory Absolute path of the directory to scan.
 * @returns Absolute paths of the Markdown files found, sorted.
 */
function listMarkdownFiles(directory: string): string[] {
  const files: string[] = [];

  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);

    if (entry.isDirectory()) {
      files.push(...listMarkdownFiles(path));
    } else if (extname(entry.name) === MARKDOWN_EXTENSION) {
      files.push(path);
    }
  }

  return files.toSorted();
}

/**
 * Collects the Markdown files to check: configured directories and root files that exist.
 *
 * @param root Absolute path of the repository root.
 * @returns Absolute paths of the files to check.
 */
export function collectMarkdownFiles(root: string): string[] {
  const files: string[] = [];

  for (const directory of MARKDOWN_DIRECTORIES) {
    const path = join(root, directory);

    if (existsSync(path)) {
      files.push(...listMarkdownFiles(path));
    }
  }

  for (const file of MARKDOWN_ROOT_FILES) {
    const path = join(root, file);

    if (existsSync(path)) {
      files.push(path);
    }
  }

  return files.filter((file) => !MARKDOWN_IGNORED_FILES.includes(relative(root, file).replaceAll("\\", "/")));
}

/**
 * Applies a visitor to every token of a tree, children included.
 *
 * @param tokens Tokens to walk.
 * @param visit Callback invoked for each token.
 */
function walk(tokens: readonly Token[], visit: (token: Token) => void): void {
  for (const token of tokens) {
    visit(token);

    if ("tokens" in token && token.tokens) {
      walk(token.tokens, visit);
    }

    if (token.type === "list") {
      for (const item of (token as Tokens.List).items) {
        walk(item.tokens, visit);
      }
    }

    if (token.type === "table") {
      const table = token as Tokens.Table;

      for (const cell of [...table.header, ...table.rows.flat()]) {
        walk(cell.tokens, visit);
      }
    }
  }
}

/**
 * Extracts the rendered text of inline tokens, without Markdown syntax (as GitHub slugs it).
 *
 * @param tokens Inline tokens of a heading.
 * @returns Plain text of the heading.
 */
function plainText(tokens: readonly Token[]): string {
  let text = "";

  for (const token of tokens) {
    if ("tokens" in token && token.tokens) {
      text += plainText(token.tokens);
    } else if (token.type === "html") {
      continue;
    } else if ("text" in token && typeof token.text === "string") {
      text += token.text;
    }
  }

  return text;
}

/**
 * Computes the anchors a Markdown document exposes: GitHub heading slugs and explicit HTML ids.
 *
 * @param tokens Lexed tokens of the document.
 * @returns Set of anchor names, without the leading `#`.
 */
function collectAnchors(tokens: readonly Token[]): Set<string> {
  const anchors = new Set<string>();
  const slugger = new GithubSlugger();

  walk(tokens, (token) => {
    if (token.type === "heading") {
      anchors.add(slugger.slug(plainText((token as Tokens.Heading).tokens)));
    } else if (token.type === "html") {
      for (const match of token.raw.matchAll(HTML_ANCHOR)) {
        anchors.add(match[1] ?? "");
      }
    }
  });

  return anchors;
}

/**
 * Collects the destinations of all links and images of a document.
 *
 * @param tokens Lexed tokens of the document.
 * @returns Destinations as written in the source, references already resolved.
 */
function collectHrefs(tokens: readonly Token[]): string[] {
  const hrefs: string[] = [];

  walk(tokens, (token) => {
    if (token.type === "link" || token.type === "image") {
      hrefs.push((token as Tokens.Link).href);
    }
  });

  return hrefs;
}

/**
 * Decodes a URL component, leaving it untouched when it is not valid percent-encoding.
 *
 * @param value Encoded component.
 * @returns Decoded component.
 */
function decode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/**
 * Lexes a Markdown file.
 *
 * @param path Absolute path of the file.
 * @returns Block tokens of the document.
 */
function lex(path: string): Token[] {
  return new Lexer().lex(readFileSync(path, "utf8"));
}

/**
 * Checks every relative link of the given Markdown files.
 *
 * The target must exist and, for Markdown targets, the `#anchor` must match one of their headings or HTML ids.
 *
 * @param root Absolute path of the repository root, used to report relative paths.
 * @param files Absolute paths of the Markdown files to check.
 * @returns The broken links found, in file order.
 */
export function checkLinks(root: string, files: readonly string[]): LinkProblem[] {
  const problems: LinkProblem[] = [];
  const anchorsCache = new Map<string, Set<string>>();

  const anchorsOf = (path: string): Set<string> => {
    const cached = anchorsCache.get(path);

    if (cached) {
      return cached;
    }

    const anchors = collectAnchors(lex(path));

    anchorsCache.set(path, anchors);

    return anchors;
  };

  for (const file of files) {
    for (const href of collectHrefs(lex(file))) {
      if (EXTERNAL_HREF.test(href)) {
        continue;
      }

      const hashIndex = href.indexOf("#");
      const pathPart = (hashIndex === -1 ? href : href.slice(0, hashIndex)).split("?")[0] ?? "";
      const fragment = hashIndex === -1 ? "" : href.slice(hashIndex + 1);
      const target = pathPart === "" ? file : resolve(dirname(file), decode(pathPart));
      const report = (reason: string): void => {
        problems.push({
          file: relative(root, file),
          href,
          reason,
        });
      };

      if (!existsSync(target)) {
        report("target file not found");
      } else if (
        fragment !== "" &&
        extname(target) === MARKDOWN_EXTENSION &&
        statSync(target).isFile() &&
        !anchorsOf(target).has(decode(fragment))
      ) {
        report("anchor not found in target");
      }
    }
  }

  return problems;
}
