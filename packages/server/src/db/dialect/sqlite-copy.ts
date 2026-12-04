import { Database } from "bun:sqlite";

/** Longest wait for a lock held by the server, as its own connections wait. */
const COPY_BUSY_TIMEOUT_MS = 5000;

/**
 * Writes a consistent copy of a SQLite database to an empty file, while other connections may write to it.
 *
 * `VACUUM INTO` reads the database in one read transaction, the content of its write-ahead log included, so the copy
 * holds every transaction committed before it starts and none after. The source is opened read-only: a missing file
 * is an error, never a new empty database.
 *
 * @param sourcePath - Path of the database file.
 * @param targetPath - Path of the copy: a missing or empty file, which SQLite fills.
 * @throws {Error} The source cannot be opened, or the copy cannot be written.
 */
export function copySqliteDatabase(sourcePath: string, targetPath: string): void {
  const database = new Database(sourcePath, { readonly: true });

  try {
    database.run(`PRAGMA busy_timeout = ${COPY_BUSY_TIMEOUT_MS}`);
    database.run("VACUUM INTO ?", [targetPath]);
  } finally {
    database.close();
  }
}
