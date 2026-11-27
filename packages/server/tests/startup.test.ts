import { describe, expect, test } from "bun:test";
import { fileURLToPath } from "node:url";
import { SECRET_KEY_MIN_BYTES } from "../src/utils/vars";
import { REQUIRED_VARS, withRequiredVars } from "./required-vars";

const ENTRY_POINT = fileURLToPath(new URL("../src/index.ts", import.meta.url));

/** Longest wait for a server that refuses to start, which exits as soon as it has read its variables. */
const STARTUP_TIMEOUT_MS = 10_000;

type StartupResult = {
  readonly exitCode: number | null;
  readonly output: string;
};

/** Runs the server with exactly the given variables: `--no-env-file` keeps a local `.env` out of the test. */
async function startServer(env: NodeJS.ProcessEnv): Promise<StartupResult> {
  const child = Bun.spawn([process.execPath, "--no-env-file", ENTRY_POINT], {
    env,
    stdout: "pipe",
    stderr: "pipe",
    timeout: STARTUP_TIMEOUT_MS,
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);

  return {
    exitCode,
    output: stdout + stderr,
  };
}

describe("server startup", () => {
  test("refuses to start without SECRET_KEY, with a log line naming it", async () => {
    const { SECRET_KEY: _secretKey, ...env } = REQUIRED_VARS;
    const { exitCode, output } = await startServer(env);

    expect(exitCode).toBe(1);
    expect(output).toContain("The server cannot start.");
    expect(output).toContain("SECRET_KEY");
  });

  test("refuses to start with a SECRET_KEY shorter than 32 bytes", async () => {
    const shortKey = "k".repeat(SECRET_KEY_MIN_BYTES - 1);
    const { exitCode, output } = await startServer(withRequiredVars({ SECRET_KEY: shortKey }));

    expect(exitCode).toBe(1);
    expect(output).toContain("SECRET_KEY must be at least 32 bytes long.");
    expect(output).not.toContain(shortKey);
  });
});
