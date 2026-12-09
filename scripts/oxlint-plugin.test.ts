import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { parseOxlintOutput } from "./oxlint-output";

const require = createRequire(import.meta.url);

const OXLINT_BIN = join(dirname(require.resolve("oxlint/package.json")), "bin", "oxlint");

const PLUGIN_PATH = join(import.meta.dir, "oxlint-plugin.ts");

type Diagnostic = {
  readonly code: string;
  readonly filename: string;
  readonly line: number;
};

let root = "";

/**
 * Lints with only the rules of the plugin enabled; the extension of `filename` selects the parser.
 */
async function lint(filename: string, code: string): Promise<Diagnostic[]> {
  const config = {
    categories: {
      correctness: "off",
    },
    jsPlugins: [PLUGIN_PATH.replaceAll("\\", "/")],
    rules: {
      "spendid/comment-summary": "error",
      "spendid/no-plan-reference": "error",
      "spendid/no-raw-router": "error",
    },
  };

  await writeFile(join(root, ".oxlintrc.json"), JSON.stringify(config));
  await writeFile(join(root, filename), code);

  const args = [process.execPath, "--bun", OXLINT_BIN, "--format", "json", filename];
  const result = Bun.spawnSync(args, {
    cwd: root,
  });
  const output = parseOxlintOutput(result.stdout.toString());

  return output.diagnostics.map((diagnostic) => ({
    code: diagnostic.code,
    filename: diagnostic.filename,
    line: diagnostic.labels[0]?.span.line ?? 0,
  }));
}

function expected(rule: string, filename: string, lines: readonly number[]): Diagnostic[] {
  return lines.map((line) => ({ code: `spendid(${rule})`, filename, line }));
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "spendid-oxlint-"));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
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

describe("no-raw-router", () => {
  test("rejects a router built with the OpenAPIHono class", async () => {
    const code = 'import { OpenAPIHono } from "@hono/zod-openapi";\n\nexport const router = new OpenAPIHono();\n';

    expect(await lint("a.ts", code)).toEqual(expected("no-raw-router", "a.ts", [3]));
  });

  test("accepts another class and a call of createRouter", async () => {
    const code = "export const a = new Map();\nexport const b = createRouter();\n";

    expect(await lint("a.ts", code)).toEqual([]);
  });
});
