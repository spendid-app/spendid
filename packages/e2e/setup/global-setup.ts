import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LOW_LIMITS, PRIVATE_HOST, REGISTRATION_CODE } from "../support/config";
import { publishStack } from "../support/stack";
import type { RunningServer, ServerName } from "../support/stack";
import { createServerDatabase } from "./databases";
import { startMailSink } from "./mail-sink";
import { requireWebClient, startServer } from "./servers";
import type { PublicAddress, ServerSettings } from "./servers";

/** Undoes one step of the setup. */
type Cleanup = () => Promise<void>;

/**
 * Runs every cleanup, the last one first, whatever the others do.
 *
 * @throws {AggregateError} Some of them failed.
 */
async function runAll(cleanups: readonly Cleanup[]): Promise<void> {
  const errors: unknown[] = [];

  for (const cleanup of cleanups.toReversed()) {
    try {
      await cleanup();
    } catch (error) {
      errors.push(error);
    }
  }

  if (errors.length > 0) {
    throw new AggregateError(errors, `${errors.length} cleanup(s) of the run failed.`);
  }
}

/** Starts one server on a database and a storage folder of its own. */
async function startOnNewDatabase(
  name: ServerName,
  settings: ServerSettings,
  folder: string,
  cleanups: Cleanup[],
  address?: PublicAddress,
): Promise<RunningServer> {
  const database = await createServerDatabase();
  const secretKey = crypto.randomUUID().repeat(2);

  cleanups.push(database.drop);

  const server = await startServer(
    name,
    {
      DATABASE_URL: database.url,
      SECRET_KEY: secretKey,
      STORAGE_DIR: join(folder, name),
      // Each browser gives an address of its own, as the rate limits would otherwise count them together.
      TRUST_PROXY: "true",
      ...settings,
    },
    address,
  );

  cleanups.push(server.stop);

  return { url: server.url, databaseUrl: database.url, secretKey };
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

    const start = async (name: ServerName, settings: ServerSettings, address?: PublicAddress): Promise<RunningServer> =>
      await startOnNewDatabase(name, settings, folder, cleanups, address);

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
        network: await start(
          "network",
          { REGISTRATION: "open" },
          { host: PRIVATE_HOST, baseUrlOf: (origin) => origin },
        ),
        secured: await start(
          "secured",
          { REGISTRATION: "open" },
          { host: PRIVATE_HOST, baseUrlOf: (origin) => origin.replace("http:", "https:") },
        ),
      },
      mailFolder,
    });
  } catch (error) {
    try {
      await runAll(cleanups);
    } catch (cleanupError) {
      throw new AggregateError([error, cleanupError], "The setup failed, and so did its cleanup.", {
        cause: cleanupError,
      });
    }

    throw error;
  }

  return async () => await runAll(cleanups);
}
