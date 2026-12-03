import type { OpenDatabase } from "../db/database";
import { checkMigrationsApplied } from "../db/migrator";
import type { Database } from "../db/schema";
import { configureLogging } from "./logger";
import type { ScopedLogger } from "./logger";
import { DEFAULT_LOG_LEVEL, readLogFormat, readVars } from "./vars";
import type { Vars } from "./vars";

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
    configureLogging(DEFAULT_LOG_LEVEL, undefined, readLogFormat());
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
