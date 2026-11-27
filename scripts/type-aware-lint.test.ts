import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { isJsonObject } from "./json";
import { parseOxlintOutput } from "./oxlint-output";

const require = createRequire(import.meta.url);

const OXLINT_BIN = join(dirname(require.resolve("oxlint/package.json")), "bin", "oxlint");

const TSGOLINT_BIN = createRequire(require.resolve("oxlint-tsgolint/package.json")).resolve(
  `@oxlint-tsgolint/${process.platform}-${process.arch}/tsgolint${process.platform === "win32" ? ".exe" : ""}`,
);

const REPOSITORY_CONFIG = join(import.meta.dir, "..", ".oxlintrc.json");

const PLUGIN_PATH = join(import.meta.dir, "oxlint-plugin.ts");

const SCRATCH_FILE = "scratch.ts";

let root = "";

/** Lints a scratch file with the configuration of the repository and returns the codes of its diagnostics. */
async function lintScratch(code: string): Promise<string[]> {
  const repositoryConfig: unknown = JSON.parse(await readFile(REPOSITORY_CONFIG, "utf8"));

  if (!isJsonObject(repositoryConfig)) {
    throw new Error("The configuration of the repository is not a JSON object.");
  }

  const config = {
    ...repositoryConfig,
    jsPlugins: [PLUGIN_PATH.replaceAll("\\", "/")],
  };

  await writeFile(join(root, ".oxlintrc.json"), JSON.stringify(config));
  await writeFile(
    join(root, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: {
        strict: true,
        target: "esnext",
        module: "esnext",
        moduleResolution: "bundler",
        noEmit: true,
      },
      include: [SCRATCH_FILE],
    }),
  );
  await writeFile(join(root, SCRATCH_FILE), code);

  const args = [process.execPath, "--bun", OXLINT_BIN, "--type-aware", "--format", "json", SCRATCH_FILE];
  const result = Bun.spawnSync(args, {
    cwd: root,
    env: {
      ...process.env,
      OXLINT_TSGOLINT_PATH: TSGOLINT_BIN,
    },
  });
  const output = parseOxlintOutput(result.stdout.toString());

  return output.diagnostics.map((diagnostic) => diagnostic.code);
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "spendid-type-aware-"));
});

afterEach(async () => {
  await rm(root, {
    recursive: true,
    force: true,
  });
});

describe("type-aware rules", () => {
  test("a forgotten await is reported", async () => {
    const code = [
      "async function save(): Promise<void> {}",
      "",
      "export async function run(): Promise<void> {",
      "  save();",
      "}",
      "",
    ].join("\n");

    expect(await lintScratch(code)).toEqual(["typescript(no-floating-promises)"]);
  });

  test("a promise in a condition is reported", async () => {
    const code = [
      "async function isAllowed(): Promise<boolean> {",
      "  return true;",
      "}",
      "",
      "export function run(): void {",
      "  if (isAllowed()) {",
      "    return;",
      "  }",
      "}",
      "",
    ].join("\n");

    expect(await lintScratch(code)).toEqual(["typescript(no-misused-promises)"]);
  });

  test("an await of a value that is not a promise is reported", async () => {
    const code = [
      "function count(): number {",
      "  return 1;",
      "}",
      "",
      "export async function run(): Promise<number> {",
      "  return await count();",
      "}",
      "",
    ].join("\n");

    expect(await lintScratch(code)).toEqual(["typescript(await-thenable)"]);
  });

  test("a switch that misses a case is reported", async () => {
    const code = [
      'type Kind = "a" | "b";',
      "",
      "export function run(kind: Kind): void {",
      "  switch (kind) {",
      '    case "a": {',
      "      return;",
      "    }",
      "  }",
      "}",
      "",
    ].join("\n");

    expect(await lintScratch(code)).toEqual(["typescript(switch-exhaustiveness-check)"]);
  });

  test("an assertion that narrows a type is reported", async () => {
    const code = ["export function run(value: unknown): string {", "  return value as string;", "}", ""].join("\n");

    expect(await lintScratch(code)).toEqual(["typescript(no-unsafe-type-assertion)"]);
  });

  test("awaited, handled and exhaustive code is accepted", async () => {
    const code = [
      'type Kind = "a" | "b";',
      "",
      "async function save(): Promise<void> {}",
      "",
      "export async function run(kind: Kind): Promise<void> {",
      "  await save();",
      "",
      "  switch (kind) {",
      '    case "a": {',
      "      return;",
      "    }",
      "",
      '    case "b": {',
      "      return;",
      "    }",
      "  }",
      "}",
      "",
    ].join("\n");

    expect(await lintScratch(code)).toEqual([]);
  });
});
