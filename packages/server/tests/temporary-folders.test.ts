import { expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { temporaryFolder } from "./temporary-folders";

/** A run of a whole test file in another process takes a few seconds on a busy machine. */
const NESTED_RUN_TIMEOUT_MS = 30_000;

/** A test file that creates temporary folders and removes none itself. */
const TEST_FILE = "./tests/vars.test.ts";

test(
  "a test run removes the temporary folders it created",
  async () => {
    const systemFolder = temporaryFolder("system");
    const run = Bun.spawn([process.execPath, "test", TEST_FILE], {
      cwd: join(import.meta.dir, ".."),
      env: { ...process.env, TMPDIR: systemFolder, TEMP: systemFolder, TMP: systemFolder },
      stdout: "ignore",
      stderr: "ignore",
    });

    expect(await run.exited).toBe(0);
    expect(readdirSync(systemFolder)).toEqual([]);
  },
  NESTED_RUN_TIMEOUT_MS,
);
