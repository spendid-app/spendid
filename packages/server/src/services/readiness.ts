import type { OpenDatabase } from "../db/database";
import { checkMigrationsApplied } from "../db/migrator";
import type { Database } from "../db/schema";
import { createLogger } from "../utils/logger";

const log = createLogger("health");

/** Longest wait for the database during a readiness check, after which the server counts as not ready. */
const READINESS_TIMEOUT_MS = 5000;

/** What the readiness check reads. */
export type ReadinessDependencies = {
  /** Database of the server; without one, the server is never ready. */
  readonly database: OpenDatabase<Database> | undefined;
  /** Longest wait for the database, in milliseconds; {@link READINESS_TIMEOUT_MS} by default. */
  readonly timeoutMs?: number | undefined;
  /** Folder of the migration files; the one of the server by default. */
  readonly migrationsDirectory?: string | undefined;
};

class ReadinessTimeoutError extends Error {
  constructor(timeoutMs: number) {
    super(`The database did not answer the readiness check within ${timeoutMs} ms.`);
    this.name = "ReadinessTimeoutError";
  }
}

async function failAfter(timeoutMs: number, signal: AbortSignal): Promise<never> {
  return await new Promise<never>((_resolve, reject) => {
    const timer = setTimeout(() => reject(new ReadinessTimeoutError(timeoutMs)), timeoutMs);

    signal.addEventListener("abort", () => clearTimeout(timer));
  });
}

async function checkWithin(dependencies: ReadinessDependencies, database: OpenDatabase<Database>): Promise<void> {
  const settled = new AbortController();

  try {
    await Promise.race([
      checkMigrationsApplied(database, dependencies.migrationsDirectory),
      failAfter(dependencies.timeoutMs ?? READINESS_TIMEOUT_MS, settled.signal),
    ]);
  } finally {
    settled.abort();
  }
}

/**
 * Tells whether the server can serve requests.
 *
 * It can when its database answers and has every migration of the code applied, unchanged.
 * The cause of a failure is logged, never answered: the route only says that the server is not ready.
 *
 * @param dependencies - Database to check and longest wait for it.
 * @returns `true` when the server is ready.
 */
export async function isReady(dependencies: ReadinessDependencies): Promise<boolean> {
  const { database } = dependencies;

  if (database === undefined) {
    log.warning("The server is not ready: it has no database.");

    return false;
  }

  try {
    await checkWithin(dependencies, database);

    return true;
  } catch (error) {
    log.error(
      "The server is not ready: the database cannot be reached or its schema is not the one of the code.",
      error,
    );

    return false;
  }
}
