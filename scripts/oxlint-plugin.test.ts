import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

/** Resolves the packages of the repository from this file. */
const require = createRequire(import.meta.url);

/** Entry point of the oxlint command line, run with the current Bun as in `bun run lint`. */
const OXLINT_BIN = join(dirname(require.resolve("oxlint/package.json")), "bin", "oxlint");

/** Entry point of the oxfmt command line, which finishes the layout after a fix. */
const OXFMT_BIN = join(dirname(require.resolve("oxfmt/package.json")), "bin", "oxfmt");

/** The plugin under test, referenced by absolute path from the temporary configuration. */
const PLUGIN_PATH = join(import.meta.dir, "oxlint-plugin.ts");

/** One diagnostic of the JSON output of oxlint, reduced to what the tests compare. */
type Diagnostic = {
  readonly code: string;
  readonly filename: string;
  readonly line: number;
};

/** A diagnostic as oxlint writes it with `--format json`. */
type RawDiagnostic = {
  readonly code: string;
  readonly filename: string;
  readonly labels: readonly {
    readonly span: {
      readonly line: number;
    };
  }[];
};

/** The JSON output of oxlint. */
type OxlintOutput = {
  readonly diagnostics: readonly RawDiagnostic[];
};

let root = "";

/**
 * Lints one file with only the rules of the plugin enabled.
 *
 * @param filename - Name of the file, whose extension selects the parser.
 * @param code - Content of the file.
 * @param fix - Whether to apply the fixes to the file.
 * @returns The diagnostics left after the run.
 */
async function lint(filename: string, code: string, fix = false): Promise<Diagnostic[]> {
  const config = {
    categories: {
      correctness: "off",
    },
    jsPlugins: [PLUGIN_PATH.replaceAll("\\", "/")],
    rules: {
      "spendid/comment-summary": "error",
      "spendid/multiline-objects": "error",
      "spendid/no-plan-reference": "error",
    },
  };

  await writeFile(join(root, ".oxlintrc.json"), JSON.stringify(config));
  await writeFile(join(root, filename), code);

  const args = [process.execPath, "--bun", OXLINT_BIN, "--format", "json", ...(fix ? ["--fix"] : []), filename];
  const result = Bun.spawnSync(args, {
    cwd: root,
  });
  const output = JSON.parse(result.stdout.toString()) as OxlintOutput;

  return output.diagnostics.map((diagnostic) => ({
    code: diagnostic.code,
    filename: diagnostic.filename,
    line: diagnostic.labels[0]?.span.line ?? 0,
  }));
}

/**
 * Lints one file, applies the fixes, formats it with oxfmt and returns its new content.
 *
 * @param filename - Name of the file.
 * @param code - Content of the file before the fixes.
 * @returns The content of the file after the fixes and the formatter.
 */
async function fixed(filename: string, code: string): Promise<string> {
  await lint(filename, code, true);
  Bun.spawnSync([process.execPath, "--bun", OXFMT_BIN, filename], {
    cwd: root,
  });

  return readFile(join(root, filename), "utf8");
}

/**
 * Builds the expected diagnostics of one rule.
 *
 * @param rule - Name of the rule, without the plugin prefix.
 * @param filename - File of the diagnostics.
 * @param lines - Line of each expected diagnostic.
 * @returns The expected diagnostics.
 */
function expected(rule: string, filename: string, lines: readonly number[]): Diagnostic[] {
  return lines.map((line) => ({
    code: `spendid(${rule})`,
    filename,
    line,
  }));
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "spendid-oxlint-"));
});

afterEach(async () => {
  await rm(root, {
    recursive: true,
    force: true,
  });
});

describe("multiline-objects", () => {
  test("rejects an object literal with two properties on one line", async () => {
    expect(await lint("a.ts", "export const a = { b: 1, c: 2 };\n")).toEqual(
      expected("multiline-objects", "a.ts", [1]),
    );
  });

  test("rejects two properties that share a line in an expanded object", async () => {
    const code = "export const a = {\n  b: 1, c: 2,\n};\n";

    expect(await lint("a.ts", code)).toEqual(expected("multiline-objects", "a.ts", [1]));
  });

  test("counts spread elements as properties", async () => {
    const code = "const b = {};\nexport const a = { ...b, c: 2 };\n";

    expect(await lint("a.ts", code)).toEqual(expected("multiline-objects", "a.ts", [2]));
  });

  test("checks the script of a Vue component", async () => {
    const code = '<template><p /></template>\n<script setup lang="ts">\nconst a = { b: 1, c: 2 };\n</script>\n';

    expect(await lint("a.vue", code)).toEqual(expected("multiline-objects", "a.vue", [3]));
  });

  test("accepts an expanded object, a single property, an empty object and nested single properties", async () => {
    const code = "export const a = {\n  b: { c: 1 },\n  d: {},\n};\nexport const e = { f: 1 };\n";

    expect(await lint("a.ts", code)).toEqual([]);
  });

  test("leaves destructuring, imports and type literals alone", async () => {
    const code = [
      'import { readFile, writeFile } from "node:fs";',
      "type Point = { x: number; y: number };",
      "export function f({ x, y }: Point): void {",
      "  const { length, at } = [x, y];",
      "  void [readFile, writeFile, length, at];",
      "}",
      "",
    ].join("\n");

    expect(await lint("a.ts", code)).toEqual([]);
  });

  test("fixes an object so that oxfmt prints one property per line", async () => {
    expect(await fixed("a.ts", "export const a = { b: 1, c: 2 };\n")).toBe(
      "export const a = {\n  b: 1,\n  c: 2,\n};\n",
    );
  });
});

describe("comment-summary", () => {
  test("accepts a one-line JSDoc and a summary followed by a blank line", async () => {
    const code =
      "/** Summary. */\nexport const a = 1;\n\n/**\n * Summary.\n *\n * Details\n * on two lines.\n */\nexport const b = 2;\n";

    expect(await lint("a.ts", code)).toEqual([]);
  });

  test("rejects a summary wrapped on two lines", async () => {
    const code = "/**\n * A summary that the width\n * wrapped.\n */\nexport const a = 1;\n";

    expect(await lint("a.ts", code)).toEqual(expected("comment-summary", "a.ts", [1]));
  });

  test("rejects details that follow the summary without a blank line", async () => {
    const code = "/**\n * Summary.\n * Details.\n */\nexport const a = 1;\n";

    expect(await lint("a.ts", code)).toEqual(expected("comment-summary", "a.ts", [1]));
  });

  test("rejects a summary longer than 120 characters", async () => {
    const code = `/** ${"a".repeat(120)}. */\nexport const a = 1;\n`;

    expect(await lint("a.ts", code)).toEqual(expected("comment-summary", "a.ts", [1]));
  });

  test("checks plain block comments and Vue scripts, not line comments", async () => {
    const code =
      '<script setup lang="ts">\n// a line comment\n/* a block comment */\nconst a = 1;\nvoid a;\n</script>\n';

    expect(await lint("a.vue", code)).toEqual(expected("comment-summary", "a.vue", [3]));
  });

  test("ignores tool directives and tag-only comments", async () => {
    const code = "/* eslint-disable */\n/** @type {number} */\nexport const a = /* #__PURE__ */ Number(1);\n";

    expect(await lint("a.ts", code)).toEqual([]);
  });
});

describe("no-plan-reference", () => {
  test("rejects a line comment and a JSDoc that cite the design documents", async () => {
    const code =
      "// As in `functional.md`.\nexport const a = 1;\n\n/**\n * Summary.\n *\n * See ADR 0004.\n */\nexport const b = 2;\n";

    expect(await lint("a.ts", code)).toEqual(expected("no-plan-reference", "a.ts", [1, 4]));
  });

  test("checks the comments of a Vue component", async () => {
    const code =
      '<template><p /></template>\n<script setup lang="ts">\n// See docs/dev/plan.\nconst a = 1;\nvoid a;\n</script>\n';

    expect(await lint("a.vue", code)).toEqual(expected("no-plan-reference", "a.vue", [3]));
  });

  test("accepts a comment that states its rule and a string that holds a path", async () => {
    const code = '/** The admin does not adjust it. */\nexport const a = "docs/dev/plan/schema.sql";\n';

    expect(await lint("a.ts", code)).toEqual([]);
  });
});
