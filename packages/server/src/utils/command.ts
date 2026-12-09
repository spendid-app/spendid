import { openDatabase } from "../db/database";
import type { Kysely } from "kysely";
import type { OpenDatabase } from "../db/database";
import { checkMigrationsApplied } from "../db/migrator";
import type { Database } from "../db/schema";
import { configureLogging } from "./logger";
import type { ScopedLogger } from "./logger";
import { DEFAULT_LOG_LEVEL, readLogFormat, readVars } from "./vars";
import type { Vars } from "./vars";

/** Writes the logs of a command that has not read its variables: from the default level, in the format of the environment. */
export function configureDefaultLogging(): void {
  configureLogging(DEFAULT_LOG_LEVEL, undefined, readLogFormat());
}

/** Writes the logs of a command from `LOG_LEVEL`, in the format of the environment. */
export function configureCommandLogging(vars: Vars): void {
  configureLogging(vars.LOG_LEVEL, undefined, readLogFormat());
}

/**
 * Reads the variables of the server for a command that runs next to it, and exits with code 1 when one is invalid.
 *
 * @param log - Logger of the command, configured here to write the error.
 * @param failure - Sentence that says what the command could not do.
 * @returns The validated variables.
 */
export function readCommandVars(log: ScopedLogger, failure: string): Vars {
  try {
    return readVars();
  } catch (error) {
    configureDefaultLogging();
    log.error(failure, error);

    return process.exit(1);
  }
}

/**
 * Tells whether the database has the schema of the code, and logs why when it has not.
 *
 * A command never migrates: a database that is behind is left to the server, which migrates it at startup.
 *
 * @param log - Logger of the command.
 * @param failure - Sentence that says what the command could not do.
 */
export async function hasCurrentSchema(
  database: OpenDatabase<Database>,
  log: ScopedLogger,
  failure: string,
): Promise<boolean> {
  try {
    await checkMigrationsApplied(database);

    return true;
  } catch (error) {
    log.error(failure, error);

    return false;
  }
}

/**
 * Opens the database of `DATABASE_URL`, runs a command on it once its schema is current, closes it and exits.
 *
 * The exit code is 0 when the work reports success, and 1 when it does not or when the schema is not current.
 *
 * @param vars - Validated variables of the server.
 * @param log - Logger of the command.
 * @param failure - Sentence that says what the command could not do.
 * @param work - The command, given the migrated database; resolves to whether it succeeded.
 */
export async function runDatabaseCommand(
  vars: Vars,
  log: ScopedLogger,
  failure: string,
  work: (db: Kysely<Database>) => Promise<boolean>,
): Promise<never> {
  const database = openDatabase<Database>(vars.DATABASE_URL, { postgresPoolSize: vars.POSTGRES_POOL_SIZE });
  const done = (await hasCurrentSchema(database, log, failure)) && (await work(database.db));

  await database.db.destroy();

  return process.exit(done ? 0 : 1);
}
