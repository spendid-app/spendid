import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { mkdir, open, readFile } from "node:fs/promises";
import { createServer } from "node:net";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { TIMEOUTS_MS } from "../support/config";

const PACKAGES = join(import.meta.dirname, "..", "..");

const SERVER_PACKAGE = join(PACKAGES, "server");

const SERVER_ENTRY = join(SERVER_PACKAGE, "src", "index.ts");

/** Entry page of the built web client, which the server serves. */
const WEB_CLIENT_INDEX = join(PACKAGES, "web", "dist", "index.html");

/** Folder of the output of each server. */
const LOG_FOLDER = join(import.meta.dirname, "..", "logs");

/** Pause between two checks that a server is ready. */
const READY_POLL_MS = 200;

/** Longest wait for a stopped server to exit. */
const EXIT_TIMEOUT_MS = 10_000;

/** Variables of the machine that a process needs to run, on every system. */
const SYSTEM_VARIABLES = [
  "PATH",
  "HOME",
  "LANG",
  "TMPDIR",
  "TEMP",
  "TMP",
  "SystemRoot",
  "SystemDrive",
  "ComSpec",
  "PATHEXT",
  "USERPROFILE",
  "APPDATA",
  "LOCALAPPDATA",
] as const;

/** Settings of a server, over those that every server shares. */
export type ServerSettings = Readonly<Record<string, string>>;

/** Where the browsers reach a server, which listens on this machine only. */
export type PublicAddress = {
  /** Name or address of the server in the pages: `localhost` unless a file maps another one to this machine. */
  readonly host: string;
  /** Origin that the server is set up for (`BASE_URL`), from that of its pages; when they differ, it accepts both. */
  readonly baseUrlOf: (origin: string) => string;
};

const LOCAL_ADDRESS: PublicAddress = { host: "localhost", baseUrlOf: (origin) => origin };

/** Process of a server that answers. */
export type ServerProcess = {
  readonly url: string;
  readonly stop: () => Promise<void>;
};

async function freePort(): Promise<number> {
  const probe = createServer().listen(0);

  await once(probe, "listening");

  const address = probe.address();

  probe.close();
  await once(probe, "close");

  if (address === null || typeof address === "string") {
    throw new Error("The system gave no free port.");
  }

  return address.port;
}

async function isReady(url: string): Promise<boolean> {
  try {
    const response = await fetch(`${url}/ready`);

    return response.ok;
  } catch {
    return false;
  }
}

function hasExited(child: ChildProcess): boolean {
  return child.exitCode !== null || child.signalCode !== null;
}

async function stopProcess(child: ChildProcess): Promise<void> {
  if (hasExited(child)) {
    return;
  }

  const exited = new Promise<void>((resolve) => {
    child.once("exit", () => {
      resolve();
    });
  });

  child.kill();
  await Promise.race([exited, pause(EXIT_TIMEOUT_MS)]);

  if (!hasExited(child)) {
    child.kill("SIGKILL");
  }
}

/** Environment without the settings of the developer, whose mail server or limits would otherwise reach the servers. */
function systemEnvironment(): ServerSettings {
  return Object.fromEntries(
    SYSTEM_VARIABLES.flatMap((name) => {
      const value = process.env[name];

      return value === undefined ? [] : [[name, value]];
    }),
  );
}

/** Checks that the web client is built: the servers would otherwise answer without any page. */
export function requireWebClient(): void {
  if (!existsSync(WEB_CLIENT_INDEX)) {
    throw new Error("The web client is not built: run `bun run --filter @spendid/web build` first.");
  }
}

/**
 * Starts a server on a free port and waits until it is ready.
 *
 * @param name - Name of its log file, in the `logs` folder of the package.
 * @param settings - Environment variables of the server, `PORT`, `BASE_URL` and `WEB_URLS` excepted.
 * @param address - Where the browsers reach it.
 * @returns The running server, to stop at the end of the run.
 * @throws {Error} The server exited or was not ready in time; the message holds its output.
 */
export async function startServer(
  name: string,
  settings: ServerSettings,
  address: PublicAddress = LOCAL_ADDRESS,
): Promise<ServerProcess> {
  const port = await freePort();
  const localUrl = `http://localhost:${port}`;
  const url = `http://${address.host}:${port}`;
  const baseUrl = address.baseUrlOf(url);
  const logPath = join(LOG_FOLDER, `${name}.log`);

  await mkdir(LOG_FOLDER, { recursive: true });

  const log = await open(logPath, "w");
  const child = spawn("bun", ["--no-env-file", SERVER_ENTRY], {
    cwd: SERVER_PACKAGE,
    env: {
      ...systemEnvironment(),
      ...settings,
      PORT: String(port),
      BASE_URL: baseUrl,
      ...(baseUrl === url ? {} : { WEB_URLS: url }),
    },
    stdio: ["ignore", log.fd, log.fd],
  });
  const failure = new Promise<never>((_resolve, reject) => {
    child.once("error", reject);
  });

  failure.catch(() => undefined);

  const deadline = Date.now() + TIMEOUTS_MS.serverStart;

  try {
    while (!(await Promise.race([isReady(localUrl), failure]))) {
      if (hasExited(child) || Date.now() > deadline) {
        throw new Error(`The server "${name}" did not start:\n${await readFile(logPath, "utf8")}`);
      }

      await pause(READY_POLL_MS);
    }
  } catch (error) {
    await stopProcess(child);
    throw error;
  } finally {
    await log.close();
  }

  return { url, stop: async () => await stopProcess(child) };
}
