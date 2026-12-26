import { describe, expect, test } from "bun:test";

import { fillEmptyVariables, readCommandBlocks, readPageFiles, toShellScript } from "./doc-commands";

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

describe("readPageFiles", () => {
  test("lists the files that a page includes under a name, and no other include", () => {
    const page = [
      "::: code-group",
      "",
      "<<< ../docker/compose.minimal.yaml{yaml} [compose.yaml]",
      "",
      ":::",
      "",
      "<<< ../docker/minimal.env{ini} [.env]",
      "",
      "<<< ../docker/backup.sh{sh}",
      "",
    ].join("\n");

    expect(readPageFiles(page)).toEqual([
      { source: "../docker/compose.minimal.yaml", name: "compose.yaml" },
      { source: "../docker/minimal.env", name: ".env" },
    ]);
  });
});

describe("fillEmptyVariables", () => {
  test("gives a value to each named variable that is empty, and changes no other line", () => {
    const env = ["SECRET_KEY=", "BASE_URL=", "POSTGRES_PASSWORD=kept", ""].join("\n");

    expect(fillEmptyVariables(env, ["SECRET_KEY", "POSTGRES_PASSWORD"], () => "random")).toBe(
      ["SECRET_KEY=random", "BASE_URL=", "POSTGRES_PASSWORD=kept", ""].join("\n"),
    );
  });
});
