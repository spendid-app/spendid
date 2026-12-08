import { createApp } from "./app";
import { authSettings } from "./auth/settings";
import { openDatabase } from "./db/database";
import type { OpenDatabase } from "./db/database";
import { migrateToLatest } from "./db/migrator";
import type { Database } from "./db/schema";
import { createSmtpMailer } from "./mail/mailer";
import type { Mailer } from "./mail/mailer";
import { serveOptions } from "./server";
import { signalGroupChanges } from "./services/group-signals";
import { serverJobDefinitions } from "./services/job-definitions";
import { JobRunner } from "./services/job-runner";
import { MediaFiles } from "./storage/media-files";
import { ConcurrencyLimit } from "./utils/concurrency-limit";
import { configureLogging, createLogger } from "./utils/logger";
import { OpenStreams, stopOnSigterm } from "./utils/shutdown";
import { UserStreams } from "./utils/user-streams";
import { DEFAULT_LOG_LEVEL, paymentMethodKeyRing, readLogFormat, readVars, serverLimits } from "./utils/vars";
import type { Vars } from "./utils/vars";

const log = createLogger("init");

function readVarsOrExit(): Vars {
  try {
    return readVars();
  } catch (error) {
    configureLogging(DEFAULT_LOG_LEVEL, undefined, readLogFormat());
    log.error("The server cannot start.", error);

    return process.exit(1);
  }
}

/** Opens the database of `DATABASE_URL`, or stops the process: a SQLite file is opened at once. */
function openDatabaseOrExit({ DATABASE_URL, POSTGRES_POOL_SIZE }: Vars): OpenDatabase<Database> {
  try {
    return openDatabase<Database>(DATABASE_URL, { postgresPoolSize: POSTGRES_POOL_SIZE });
  } catch (error) {
    log.error("The server cannot start: the database of DATABASE_URL cannot be opened.", error);

    return process.exit(1);
  }
}

/**
 * Applies the pending migrations before the server listens, or stops the process.
 *
 * A migration that fails leaves none of the pending ones behind, and a migration modified after it was applied stops
 * the startup before anything runs: the server never serves a schema that differs from the one of its code.
 */
async function migrateOrExit(database: OpenDatabase<Database>): Promise<void> {
  try {
    const results = await migrateToLatest(database);

    log.info("The database schema is up to date.", {
      applied: results.map((result) => result.migrationName),
    });
  } catch (error) {
    log.error("The server cannot start: the migrations of the database cannot be applied.", error);
    await database.db.destroy();
    process.exit(1);
  }
}

function createMailer(vars: Vars): Mailer | undefined {
  return vars.SMTP_URL === undefined || vars.SMTP_FROM === undefined
    ? undefined
    : createSmtpMailer({
        url: vars.SMTP_URL,
        from: vars.SMTP_FROM,
      });
}

function exitProcess(code: number): void {
  process.exit(code);
}

const vars = readVarsOrExit();
const logFormat = readLogFormat();

configureLogging(vars.LOG_LEVEL, undefined, logFormat);
log.debug("The configuration is read.", {
  logLevel: vars.LOG_LEVEL,
  logFormat,
  port: vars.PORT,
  postgresPoolSize: vars.POSTGRES_POOL_SIZE,
  minClientVersion: vars.MIN_CLIENT_VERSION ?? null,
  registration: vars.REGISTRATION,
  smtp: vars.SMTP_URL !== undefined,
  trustProxy: vars.TRUST_PROXY,
  eventStreamsPerAccount: vars.EVENT_STREAMS_PER_ACCOUNT,
  imageEncodes: vars.IMAGE_ENCODES,
  keyVersion: vars.SECRET_KEY_VERSION,
  previousKey: vars.SECRET_KEY_PREVIOUS !== undefined,
});

const database = openDatabaseOrExit(vars);

await migrateOrExit(database);

const limits = serverLimits(vars);
const streams = new OpenStreams();
const userStreams = new UserStreams(vars.EVENT_STREAMS_PER_ACCOUNT);
const app = createApp({
  minClientVersion: vars.MIN_CLIENT_VERSION,
  limits,
  accounts: {
    ...authSettings(vars, createMailer(vars)),
    database,
    storageDir: vars.STORAGE_DIR,
    imageEncodes: new ConcurrencyLimit(vars.IMAGE_ENCODES),
    paymentMethodKeys: paymentMethodKeyRing(vars),
  },
  events: {
    openStreams: streams,
    userStreams,
  },
});
const server = Bun.serve(serveOptions(vars.PORT, app.fetch, limits));
const jobs = new JobRunner({
  database,
  definitions: serverJobDefinitions({
    db: database.db,
    files: new MediaFiles(vars.STORAGE_DIR),
    now: Date.now,
    onGroupLogAdvanced: signalGroupChanges(database.db, userStreams),
  }),
});

jobs.start();
stopOnSigterm({
  server,
  streams,
  jobs,
  database: database.db,
  exit: exitProcess,
});
log.info(`The server listens on port ${server.port}.`);
