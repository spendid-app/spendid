import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { checkLinks, collectMarkdownFiles, type LinkProblem } from "./links";

let root = "";

/**
 * Writes a file in the temporary repository, creating its directories.
 *
 * @param path Path relative to the temporary root.
 * @param content File content.
 */
function write(path: string, content: string): void {
  const absolute = join(root, path);

  mkdirSync(dirname(absolute), { recursive: true });
  writeFileSync(absolute, content);
}

/**
 * Runs the checker on the temporary repository.
 *
 * @returns The broken links found.
 */
function run(): LinkProblem[] {
  return checkLinks(root, collectMarkdownFiles(root));
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "spendid-links-"));
});

afterEach(() => {
  rmSync(root, {
    recursive: true,
    force: true,
  });
});

describe("checkLinks", () => {
  test("accepts valid links, anchors, references and external URLs", () => {
    write(
      "docs/a.md",
      "# Title\n\n## Détails : `code` et *style*\n\nVoir [b](b.md#section-two), [ici](#title),\n[détails](#détails--code-et-style), [réf][r], [ext](https://example.com/x#y),\n[dossier](sub/) et ![img](sub/pic.png).\n\n[r]: ./b.md\n",
    );
    write("docs/b.md", "# B\n\n## Section two\n\n## Section two\n\n[doublon](#section-two-1)\n");
    write("docs/sub/pic.png", "");
    write("README.md", "[docs](docs/a.md)\n");

    expect(run()).toEqual([]);
  });

  test("reports a link to a missing file", () => {
    write("docs/a.md", "[cassé](missing.md)\n");

    expect(run()).toEqual([
      {
        file: join("docs", "a.md"),
        href: "missing.md",
        reason: "target file not found",
      },
    ]);
  });

  test("reports a missing anchor in an existing file and in the same file", () => {
    write("docs/a.md", "# A\n\n[x](b.md#absent) [y](#nope)\n");
    write("docs/b.md", "# B\n");

    expect(run().map((problem) => problem.reason)).toEqual([
      "anchor not found in target",
      "anchor not found in target",
    ]);
  });

  test("ignores links inside code blocks and checks the root README", () => {
    write("docs/a.md", "```md\n[faux](missing.md)\n```\n");
    write("README.md", "[cassé](docs/missing.md)\n");

    expect(run().map((problem) => problem.file)).toEqual(["README.md"]);
  });

  test("skips the ignored ADR template", () => {
    write("docs/dev/decisions/0000-template.md", "[placeholder](NNNN-title.md)\n");

    expect(run()).toEqual([]);
  });
});
