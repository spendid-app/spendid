/** Longest wait for a command of the server, which opens the database, does its work and exits. */
export const COMMAND_TIMEOUT_MS = 20_000;

/** Exit code and output of one run of a command. */
export type CommandResult = {
  readonly exitCode: number | null;
  readonly output: string;
};

/** What a command is run with. */
export type CommandRun = {
  readonly env: NodeJS.ProcessEnv;
  readonly args?: readonly string[];
  /** Text on the standard input; none by default. */
  readonly input?: string;
};

/**
 * Runs a command of the server with exactly the given variables: `--no-env-file` keeps a local `.env` out of the test.
 *
 * @param script - Path of the script of the command.
 * @param run - Variables, arguments and input of the command.
 * @returns The exit code, and the standard output followed by the standard error.
 */
export async function runCommand(script: string, { env, args = [], input }: CommandRun): Promise<CommandResult> {
  const child = Bun.spawn([process.execPath, "--no-env-file", script, ...args], {
    env,
    ...(input === undefined ? {} : { stdin: new Blob([input]) }),
    stdout: "pipe",
    stderr: "pipe",
    timeout: COMMAND_TIMEOUT_MS,
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);

  return { exitCode, output: stdout + stderr };
}
