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
 * @param root - Absolute path of the repository root.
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

function isList(token: Token): token is Tokens.List {
  return token.type === "list";
}

function isTable(token: Token): token is Tokens.Table {
  return token.type === "table";
}

function isHeading(token: Token): token is Tokens.Heading {
  return token.type === "heading";
}

function isLinkOrImage(token: Token): token is Tokens.Link | Tokens.Image {
  return token.type === "link" || token.type === "image";
}

/** Visits every token of a document in order, those of list items and table cells included. */
export function walk(tokens: readonly Token[], visit: (token: Token) => void): void {
  for (const token of tokens) {
    visit(token);

    if ("tokens" in token && token.tokens) {
      walk(token.tokens, visit);
    }

    if (isList(token)) {
      for (const item of token.items) {
        walk(item.tokens, visit);
      }
    }

    if (isTable(token)) {
      for (const cell of [...token.header, ...token.rows.flat()]) {
        walk(cell.tokens, visit);
      }
    }
  }
}

/**
 * Extracts the rendered text of inline tokens, without Markdown syntax (as GitHub slugs it).
 */
function plainText(tokens: readonly Token[]): string {
  return tokens.map(tokenText).join("");
}

function tokenText(token: Token): string {
  if ("tokens" in token && token.tokens) {
    return plainText(token.tokens);
  }

  if (token.type === "html" || !("text" in token) || typeof token.text !== "string") {
    return "";
  }

  return token.text;
}

/**
 * Returns GitHub heading slugs and explicit HTML ids, without the leading `#`.
 */
function collectAnchors(tokens: readonly Token[]): Set<string> {
  const anchors = new Set<string>();
  const slugger = new GithubSlugger();

  walk(tokens, (token) => {
    if (isHeading(token)) {
      anchors.add(slugger.slug(plainText(token.tokens)));
    } else if (token.type === "html") {
      for (const match of token.raw.matchAll(HTML_ANCHOR)) {
        anchors.add(match[1] ?? "");
      }
    }
  });

  return anchors;
}

function collectHrefs(tokens: readonly Token[]): string[] {
  const hrefs: string[] = [];

  walk(tokens, (token) => {
    if (isLinkOrImage(token)) {
      hrefs.push(token.href);
    }
  });

  return hrefs;
}

/**
 * Leaves the component untouched when it is not valid percent-encoding.
 */
function decode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function lex(path: string): Token[] {
  return new Lexer().lex(readFileSync(path, "utf8"));
}

/** Path and `#fragment` of a link destination, the query left out. */
type HrefParts = {
  readonly path: string;
  readonly fragment: string;
};

function splitHref(href: string): HrefParts {
  const hashIndex = href.indexOf("#");
  const withoutFragment = hashIndex === -1 ? href : href.slice(0, hashIndex);

  return {
    path: withoutFragment.split("?")[0] ?? "",
    fragment: hashIndex === -1 ? "" : href.slice(hashIndex + 1),
  };
}

type AnchorLookup = (path: string) => ReadonlySet<string>;

/** Reads the anchors of each Markdown file once, however many links point to it. */
function createAnchorLookup(): AnchorLookup {
  const anchorsByPath = new Map<string, Set<string>>();

  return function anchorsOf(path: string): ReadonlySet<string> {
    const cached = anchorsByPath.get(path);

    if (cached) {
      return cached;
    }

    const anchors = collectAnchors(lex(path));

    anchorsByPath.set(path, anchors);

    return anchors;
  };
}

function hasAnchor(target: string, fragment: string, anchorsOf: AnchorLookup): boolean {
  return (
    fragment === "" ||
    extname(target) !== MARKDOWN_EXTENSION ||
    !statSync(target).isFile() ||
    anchorsOf(target).has(decode(fragment))
  );
}

/** Why a relative link is broken, or `undefined` when its target and anchor exist. */
function findLinkProblem(file: string, href: string, anchorsOf: AnchorLookup): string | undefined {
  const { path, fragment } = splitHref(href);
  const target = path === "" ? file : resolve(dirname(file), decode(path));

  if (!existsSync(target)) {
    return "target file not found";
  }

  return hasAnchor(target, fragment, anchorsOf) ? undefined : "anchor not found in target";
}

/**
 * Checks every relative link of the given Markdown files.
 *
 * The target must exist and, for Markdown targets, the `#anchor` must match one of their headings or HTML ids.
 *
 * @param root - Absolute path of the repository root, used to report relative paths.
 * @param files - Absolute paths of the Markdown files to check.
 * @returns The broken links found, in file order.
 */
export function checkLinks(root: string, files: readonly string[]): LinkProblem[] {
  const anchorsOf = createAnchorLookup();

  return files.flatMap((file) =>
    collectHrefs(lex(file))
      .filter((href) => !EXTERNAL_HREF.test(href))
      .flatMap((href) => {
        const reason = findLinkProblem(file, href, anchorsOf);

        return reason === undefined
          ? []
          : [
              {
                file: relative(root, file),
                href,
                reason,
              },
            ];
      }),
  );
}
