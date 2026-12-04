import { closeSync, openSync, rmSync } from "node:fs";
import { copySqliteDatabase } from "../db/dialect/sqlite-copy";
import { SQLITE_SCHEME, sqliteFilePath } from "../utils/sqlite-url";

/** Permissions of a backup file: read and written by its owner only, since it holds every account. */
const BACKUP_FILE_MODE = 0o600;

/** Raised when a backup cannot be made; its message says why, for the person who runs the command. */
class SqliteBackupError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "SqliteBackupError";
  }
}

/** Error of the file system, with the code that tells its cause. */
type FileSystemError = Error & { readonly code?: string };

function isFileSystemError(error: unknown, code: string): boolean {
  return error instanceof Error && (error as FileSystemError).code === code;
}

function databaseFilePath(databaseUrl: string): string {
  if (!SQLITE_SCHEME.test(databaseUrl)) {
    throw new SqliteBackupError(
      "The database is not SQLite: this command copies a SQLite database only. Back up PostgreSQL with pg_dump --format=custom.",
    );
  }

  const path = sqliteFilePath(databaseUrl);

  if (path === undefined) {
    throw new SqliteBackupError("DATABASE_URL must name a SQLite file by an absolute path.");
  }

  return path;
}

/** Creates the empty backup file, readable by its owner only, and refuses one that exists. */
function reserveTargetFile(targetPath: string): void {
  try {
    closeSync(openSync(targetPath, "wx", BACKUP_FILE_MODE));
  } catch (error) {
    if (isFileSystemError(error, "EEXIST")) {
      throw new SqliteBackupError(`The file ${targetPath} already exists: a backup never replaces a file.`);
    }

    if (isFileSystemError(error, "ENOENT")) {
      throw new SqliteBackupError(`The folder of ${targetPath} does not exist.`);
    }

    throw new SqliteBackupError(`The file ${targetPath} cannot be created.`, { cause: error });
  }
}

/**
 * Writes a consistent copy of the SQLite database to a new file, while the server keeps running.
 *
 * The file is created readable by its owner only. A copy that fails is removed, so that no partial file is left that
 * could pass for a backup.
 *
 * @param databaseUrl - `DATABASE_URL` of the server, a `sqlite:` URL.
 * @param targetPath - Path of the backup file, which must not exist; its folder must.
 * @throws {SqliteBackupError} The database is not SQLite, the file exists or cannot be created, or the copy failed.
 */
export function backUpSqliteDatabase(databaseUrl: string, targetPath: string): void {
  const sourcePath = databaseFilePath(databaseUrl);

  reserveTargetFile(targetPath);

  try {
    copySqliteDatabase(sourcePath, targetPath);
  } catch (error) {
    rmSync(targetPath, { force: true });
    throw new SqliteBackupError(`The SQLite database ${sourcePath} cannot be copied.`, { cause: error });
  }
}
