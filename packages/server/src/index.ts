import { createApp } from "./app";
import { openDatabase } from "./db/database";
import { serveOptions } from "./server";
import { configureLogging, logError, logInfo } from "./utils/logger";
import { OpenStreams, stopOnSigterm } from "./utils/shutdown";
import { DEFAULT_LOG_LEVEL, readVars } from "./utils/vars";
import type { Vars } from "./utils/vars";

function readVarsOrExit(): Vars {
  try {
    return readVars();
  } catch (error) {
    configureLogging(DEFAULT_LOG_LEVEL);
    logError("The server cannot start.", error);

    return process.exit(1);
  }
}

function exitProcess(code: number): void {
  process.exit(code);
}

const vars = readVarsOrExit();

configureLogging(vars.LOG_LEVEL);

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
