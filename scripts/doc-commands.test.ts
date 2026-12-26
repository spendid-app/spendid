import { describe, expect, test } from "bun:test";

import { readCommandBlocks, readFilesFrom, toShellScript } from "./doc-commands";

describe("readCommandBlocks", () => {
  test("keeps every sh block in the order of the page, those of lists and containers included", () => {
    const page = [
      "```sh",
      "first",
      "```",
      "",
      "1. A step:",
      "",
      "   ```sh",
      "   second",
      "   ```",
      "",
      "::: tip",
      "```sh [Terminal]",
      "third",
      "```",
      ":::",
      "",
    ].join("\n");

    expect(readCommandBlocks(page)).toEqual(["first", "second", "third"]);
  });

  test("leaves out a block marked as not run, and only that one", () => {
    const page = "<!-- not-run-in-ci -->\n\n```sh\ngit clone example\n```\n\nThen:\n\n```sh\nmake\n```\n";

    expect(readCommandBlocks(page)).toEqual(["make"]);
  });

  test("leaves out the blocks that are not shell commands", () => {
    expect(readCommandBlocks("```yaml\na: 1\n```\n\n```\nplain\n```\n")).toEqual([]);
  });

  test("refuses another shell language, whose commands would not run", () => {
    expect(() => readCommandBlocks("```bash\nmake\n```\n")).toThrow("fence the commands of the page as sh");
  });
});

describe("toShellScript", () => {
  test("stops at the first failure and runs each block after printing it unexpanded", () => {
    const script = toShellScript(['echo "$HOME"']);

    expect(script.startsWith("set -euo pipefail\n")).toBe(true);
    expect(script).toContain('cat <<\'END_OF_COMMANDS\'\necho "$HOME"\nEND_OF_COMMANDS\necho "$HOME"\n');
  });
});

describe("readFilesFrom", () => {
  test("replaces the address of every downloaded file of the repository, and no other address", () => {
    const script = [
      "curl -O https://raw.githubusercontent.com/spendid-app/spendid/v1.2.3/docker/minimal.env",
      "curl -O https://raw.githubusercontent.com/spendid-app/spendid/v1.2.3/docker/compose.yaml",
      "curl http://localhost:3000/health",
    ].join("\n");

    expect(readFilesFrom(script, "file:///copy/")).toBe(
      [
        "curl -O file:///copy/docker/minimal.env",
        "curl -O file:///copy/docker/compose.yaml",
        "curl http://localhost:3000/health",
      ].join("\n"),
    );
  });
});
