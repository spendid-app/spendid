import { createApp } from "./app";
import { openDatabase } from "./db/database";
import { serveOptions } from "./server";
import { configureLogging, logDebug, logError, logInfo } from "./utils/logger";
import { OpenStreams, stopOnSigterm } from "./utils/shutdown";
import { DEFAULT_LOG_LEVEL, readLogFormat, readVars } from "./utils/vars";
import type { Vars } from "./utils/vars";

function readVarsOrExit(): Vars {
  try {
    return readVars();
  } catch (error) {
    configureLogging(DEFAULT_LOG_LEVEL, undefined, readLogFormat());
    logError("The server cannot start.", error);

    return process.exit(1);
  }
}

function exitProcess(code: number): void {
  process.exit(code);
}

const vars = readVarsOrExit();
const logFormat = readLogFormat();

configureLogging(vars.LOG_LEVEL, undefined, logFormat);
logDebug("The configuration is read.", {
  logLevel: vars.LOG_LEVEL,
  logFormat,
  port: vars.PORT,
  postgresPoolSize: vars.POSTGRES_POOL_SIZE,
  minClientVersion: vars.MIN_CLIENT_VERSION ?? null,
});

const { db } = openDatabase<unknown>(vars.DATABASE_URL, { postgresPoolSize: vars.POSTGRES_POOL_SIZE });
const app = createApp({ minClientVersion: vars.MIN_CLIENT_VERSION });
const server = Bun.serve(serveOptions(vars.PORT, app.fetch));

stopOnSigterm({
  server,
  streams: new OpenStreams(),
  database: db,
  exit: exitProcess,
});
logInfo(`The server listens on port ${server.port}.`);
