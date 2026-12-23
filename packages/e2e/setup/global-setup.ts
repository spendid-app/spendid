import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LOW_LIMITS, REGISTRATION_CODE } from "../support/config";
import { publishStack } from "../support/stack";
import type { RunningServer, ServerName } from "../support/stack";
import { createServerDatabase } from "./databases";
import { startMailSink } from "./mail-sink";
import { requireWebClient, startServer } from "./servers";
import type { ServerSettings } from "./servers";

/** Undoes one step of the setup. */
type Cleanup = () => Promise<void>;

async function runAll(cleanups: readonly Cleanup[]): Promise<void> {
  for (const cleanup of cleanups.toReversed()) {
    await cleanup();
  }
}

/** Starts one server on a database and a storage folder of its own. */
async function startOnNewDatabase(
  name: ServerName,
  settings: ServerSettings,
  folder: string,
  cleanups: Cleanup[],
): Promise<RunningServer> {
  const database = await createServerDatabase();

  cleanups.push(database.drop);

  const server = await startServer(name, {
    DATABASE_URL: database.url,
    SECRET_KEY: crypto.randomUUID().repeat(2),
    STORAGE_DIR: join(folder, name),
    // Each browser gives an address of its own, as the rate limits would otherwise count them together.
    TRUST_PROXY: "true",
    ...settings,
  });

  cleanups.push(server.stop);

  return { url: server.url, databaseUrl: database.url };
}

/**
 * Starts the servers of the run, before the first test.
 *
 * @returns What stops the servers, drops their databases and removes their files, after the last test.
 */
export default async function setUp(): Promise<Cleanup> {
  requireWebClient();

  const folder = await mkdtemp(join(tmpdir(), "spendid-e2e-"));
  const mailFolder = join(folder, "mails");
  const cleanups: Cleanup[] = [async () => await rm(folder, { recursive: true, force: true, maxRetries: 10 })];

  try {
    await mkdir(mailFolder);

    const sink = await startMailSink(mailFolder);

    cleanups.push(sink.close);

    const start = async (name: ServerName, settings: ServerSettings): Promise<RunningServer> =>
      await startOnNewDatabase(name, settings, folder, cleanups);

    publishStack({
      servers: {
        open: await start("open", { REGISTRATION: "open" }),
        invite: await start("invite", {
          REGISTRATION: "invite",
          INVITE_CODE: REGISTRATION_CODE,
          SMTP_URL: sink.url,
          SMTP_FROM: "spendid <noreply@spendid.example.com>",
        }),
        closed: await start("closed", { REGISTRATION: "closed" }),
        limited: await start("limited", {
          REGISTRATION: "open",
          LIMIT_PARTICIPANTS: String(LOW_LIMITS.participants),
          LIMIT_EXPENSES: String(LOW_LIMITS.expenses),
        }),
      },
      mailFolder,
    });
  } catch (error) {
    await runAll(cleanups);
    throw error;
  }

  return async () => await runAll(cleanups);
}
