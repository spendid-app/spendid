import { PostgresDialect } from "kysely";
import { Pool, types } from "pg";
import type { CustomTypesConfig } from "pg";
import { createLogger } from "../../utils/logger";

const log = createLogger("db");

/**
 * Converts a PostgreSQL `bigint` (`int8`) sent as text into a number.
 *
 * `pg` returns `bigint` columns and `count(*)` as strings, while `bun:sqlite` returns numbers: converting here keeps
 * one type for amounts, counters and timestamps on both databases.
 *
 * @param value - Text form of the integer, as sent by PostgreSQL.
 * @returns The integer as a number.
 * @throws {RangeError} When the integer is outside the safe range of numbers, rather than losing precision.
 */
export function parseInt8(value: string): number {
  const result = Number(value);

  if (!Number.isSafeInteger(result)) {
    throw new RangeError(`The bigint ${value} is outside the safe range of JavaScript numbers.`);
  }

  return result;
}

/**
 * Logs the loss of an idle connection of the pool, which PostgreSQL closed while it restarted or stopped.
 *
 * The pool drops that connection and opens another one for the next query. Without this listener, `pg` emits the error
 * with no one to receive it, and the process ends.
 */
function logIdleConnectionError(error: Error): void {
  log.error("PostgreSQL closed an idle connection of the pool.", error);
}

type TypeParserArguments = Parameters<CustomTypesConfig["getTypeParser"]>;

function getTypeParser(oid: TypeParserArguments[0], format?: TypeParserArguments[1]): (value: string) => unknown {
  if (oid === types.builtins.INT8) {
    return parseInt8;
  }

  return types.getTypeParser(oid, format);
}

/**
 * Creates the Kysely PostgreSQL dialect on a `pg` pool.
 *
 * Transactions keep the default `READ COMMITTED` level: a writer waiting on the row lock of a group re-reads the
 * committed counter, whereas `REPEATABLE READ` would make it fail with a serialization error.
 *
 * @param connectionString - `postgres://` URL of the database.
 * @param poolSize - Largest number of connections the pool opens at once.
 * @returns The dialect, which owns the pool and closes it when Kysely is destroyed.
 */
export function createPostgresDialect(connectionString: string, poolSize: number): PostgresDialect {
  const pool = new Pool({
    connectionString,
    max: poolSize,
    types: { getTypeParser },
  });

  pool.on("error", logIdleConnectionError);

  return new PostgresDialect({ pool });
}
