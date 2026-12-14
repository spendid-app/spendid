import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { REPO_ROOT } from "./config";
import { checkLinks, collectMarkdownFiles, type LinkProblem } from "./links";

type Manifest = {
  readonly scripts: Readonly<Record<"check", string>>;
};

let root = "";

function write(path: string, content: string): void {
  const absolute = join(root, path);

  mkdirSync(dirname(absolute), { recursive: true });
  writeFileSync(absolute, content);
}

function run(): LinkProblem[] {
  return checkLinks(root, collectMarkdownFiles(root));
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "spendid-links-"));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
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

    expect(run()).toEqual([{ file: join("docs", "a.md"), href: "missing.md", reason: "target file not found" }]);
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

  test("checks the hand-written Markdown files outside docs", () => {
    const files = [
      ".claude/skills/check/SKILL.md",
      ".github/PULL_REQUEST_TEMPLATE.md",
      "CONTRIBUTING.md",
      "SECURITY.md",
      "packages/fixtures/README.md",
      "packages/web/AGENTS.md",
    ];

    for (const file of files) {
      write(file, "[broken](missing.md)\n");
    }

    expect(
      run()
        .map((problem) => problem.file.replaceAll("\\", "/"))
        .toSorted(),
    ).toEqual(files.toSorted());
  });

  test("skips the ignored ADR template", () => {
    write("docs/dev/decisions/0000-template.md", "[placeholder](NNNN-title.md)\n");

    expect(run()).toEqual([]);
  });
});

describe("the check script", () => {
  test("runs the link check, so that a broken link fails it", () => {
    const manifest: Manifest = JSON.parse(readFileSync(join(REPO_ROOT, "package.json"), "utf8"));

    expect(manifest.scripts.check.split(" && ")).toContain("bun run check:links");
  });
});
