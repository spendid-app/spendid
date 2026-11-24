import { PostgresDialect } from "kysely";
import { Pool, types } from "pg";
import type { CustomTypesConfig } from "pg";

/** Largest number of PostgreSQL connections the server keeps open. */
const POSTGRES_POOL_SIZE = 10;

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

/** Arguments `pg` passes to look up the parser of a column type. */
type TypeParserArguments = Parameters<CustomTypesConfig["getTypeParser"]>;

/**
 * Returns the parser of a PostgreSQL type: `int8` becomes a number, every other type keeps the parser of `pg`.
 *
 * @param oid - Identifier of the PostgreSQL type.
 * @param format - Format the value is sent in.
 * @returns The function that converts a sent value.
 */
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
 * @returns The dialect, which owns the pool and closes it when Kysely is destroyed.
 */
export function createPostgresDialect(connectionString: string): PostgresDialect {
  const pool = new Pool({
    connectionString,
    max: POSTGRES_POOL_SIZE,
    types: { getTypeParser },
  });

  return new PostgresDialect({ pool });
}
