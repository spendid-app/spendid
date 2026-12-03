import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { findTranslationProblems, main, type TranslationProblem } from "./check-site-translations";
import { REPO_ROOT, SITE_DOCS_DIRECTORY } from "./config";

const PAGE = "self-hosting/installation.md";

let root = "";

async function write(path: string, lines: readonly string[]): Promise<void> {
  const target = join(root, SITE_DOCS_DIRECTORY, path);

  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, `${lines.join("\n")}\n`);
}

async function writePair(english: readonly string[], french: readonly string[]): Promise<void> {
  await write(`en/${PAGE}`, english);
  await write(`fr/${PAGE}`, french);
}

function fence(language: string, content: string): string[] {
  return [`\`\`\`${language}`, content, "```", ""];
}

function problems(): TranslationProblem[] {
  return findTranslationProblems(root);
}

function differingBlock(number: number, englishCount: number, frenchCount: number): TranslationProblem {
  return {
    file: `${SITE_DOCS_DIRECTORY}/fr/${PAGE}`,
    message:
      `Code block ${number} differs from ${SITE_DOCS_DIRECTORY}/en/${PAGE} ` +
      `(${frenchCount} block(s) here, ${englishCount} there).`,
  };
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "spendid-translations-"));
});

afterEach(async () => {
  await rm(root, {
    recursive: true,
    force: true,
  });
});

describe("findTranslationProblems", () => {
  test("accepts a translated page with the same code blocks", async () => {
    await writePair(
      ["# Install", "", ...fence("sh", "bun install")],
      ["# Installer", "", ...fence("sh", "bun install")],
    );

    expect(problems()).toEqual([]);
  });

  test("rejects an English page without its French translation", async () => {
    await write(`en/${PAGE}`, ["# Install"]);

    expect(problems()).toEqual([
      {
        file: `${SITE_DOCS_DIRECTORY}/en/${PAGE}`,
        message: `The page has no translation: ${SITE_DOCS_DIRECTORY}/fr/${PAGE} is missing.`,
      },
    ]);
  });

  test("rejects a French page without its English source", async () => {
    await write(`fr/${PAGE}`, ["# Installer"]);

    expect(problems()).toEqual([
      {
        file: `${SITE_DOCS_DIRECTORY}/fr/${PAGE}`,
        message: `The page has no translation: ${SITE_DOCS_DIRECTORY}/en/${PAGE} is missing.`,
      },
    ]);
  });

  test("ignores the files that are not pages", async () => {
    await write("en/self-hosting/reverse-proxy/Caddyfile", ["example.org"]);

    expect(problems()).toEqual([]);
  });

  test("rejects differing commands", async () => {
    await writePair(fence("sh", "bun install"), fence("sh", "npm install"));

    expect(problems()).toEqual([differingBlock(1, 1, 1)]);
  });

  test("rejects a differing language", async () => {
    await writePair(fence("sh", "bun install"), fence("txt", "bun install"));

    expect(problems()).toEqual([differingBlock(1, 1, 1)]);
  });

  test("rejects a missing code block", async () => {
    await writePair([...fence("sh", "bun install"), ...fence("sh", "bun run check")], fence("sh", "bun install"));

    expect(problems()).toEqual([differingBlock(2, 2, 1)]);
  });

  test("rejects a differing block indented in a list", async () => {
    await writePair(
      ["1. Run:", "", "   ```sh", "   bun install", "   ```"],
      ["1. Lancez :", "", "   ```sh", "   bun ci", "   ```"],
    );

    expect(problems()).toEqual([differingBlock(1, 1, 1)]);
  });

  test("ignores line endings", async () => {
    await writePair(fence("sh", "bun install\r\nbun run check\r"), fence("sh", "bun install\nbun run check"));

    expect(problems()).toEqual([]);
  });

  test("lets a diagram be translated", async () => {
    await writePair(fence("mermaid", "graph LR; Client-->Server"), fence("mermaid", "graph LR; Client-->Serveur"));

    expect(problems()).toEqual([]);
  });

  test("still requires a translated diagram to be there", async () => {
    await writePair(fence("mermaid", "graph LR; Client-->Server"), ["Pas de schéma."]);

    expect(problems()).toEqual([differingBlock(1, 1, 0)]);
  });

  test("accepts two paths to the same included file", async () => {
    await writePair(["<<< ./proxy/Caddyfile{txt}"], ["<<< ../../en/self-hosting/proxy/Caddyfile{txt}"]);

    expect(problems()).toEqual([]);
  });

  test("rejects an included file that differs", async () => {
    await writePair(
      ["<<< ./proxy/Caddyfile{txt}", "<<< ./proxy/nginx.conf{nginx}"],
      ["<<< ../../en/self-hosting/proxy/Caddyfile{txt}"],
    );

    expect(problems()).toEqual([differingBlock(2, 2, 1)]);
  });
});

describe("main", () => {
  test("fails when a translation is missing", async () => {
    await write(`en/${PAGE}`, ["# Install"]);

    expect(main(root)).toBe(1);
  });

  test("passes on the repository", () => {
    expect(main(REPO_ROOT)).toBe(0);
  });
});
