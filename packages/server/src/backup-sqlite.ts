import { resolve } from "node:path";
import { backUpSqliteDatabase } from "./services/sqlite-backup";
import { configureLogging, createLogger } from "./utils/logger";
import { DEFAULT_LOG_LEVEL, readDatabaseUrl, readLogFormat } from "./utils/vars";

const log = createLogger("db");

/** What the command says when it cannot run. */
const FAILURE = "The SQLite database cannot be backed up.";

/** How to call the command, from the folder of the server or in its image. */
const USAGE = "Give the path of the backup file, and nothing else: bun src/backup-sqlite.ts /path/to/backup.db.";

/**
 * Backs up the SQLite database of `DATABASE_URL` to a new file, and logs the outcome.
 *
 * @param args - Arguments of the command: the path of the backup file alone, relative to the working folder or
 *   absolute.
 * @param env - Environment that holds `DATABASE_URL` or `DATABASE_URL_FILE`.
 * @returns Whether the backup was written.
 */
export function runSqliteBackup(args: readonly string[], env: NodeJS.ProcessEnv): boolean {
  const [target, ...extra] = args;

  if (target === undefined || target === "" || extra.length > 0) {
    log.error(FAILURE, new Error(USAGE));

    return false;
  }

  const targetPath = resolve(target);

  try {
    const startedAt = performance.now();

    backUpSqliteDatabase(readDatabaseUrl(env), targetPath);
    log.info("The SQLite database is backed up.", {
      targetPath,
      durationMs: Math.round(performance.now() - startedAt),
    });

    return true;
  } catch (error) {
    log.error(FAILURE, error);

    return false;
  }
}

if (import.meta.main) {
  configureLogging(DEFAULT_LOG_LEVEL, undefined, readLogFormat());
  process.exit(runSqliteBackup(process.argv.slice(2), process.env) ? 0 : 1);
}
