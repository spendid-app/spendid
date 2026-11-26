import { sql } from "kysely";
import type { Expression, RawBuilder } from "kysely";

const INTEGER_TEXT = /^-?\d+$/;

/**
 * Selects an integer aggregate as the text of its exact value, the same on PostgreSQL and SQLite.
 *
 * Neither driver returns an aggregate of amounts as an exact number: `sum` of a `bigint` is a `numeric` on
 * PostgreSQL, which `pg` returns as a string, and `bun:sqlite` returns every integer as a `number`, which rounds
 * above 2^53 without an error. Casting to `bigint` makes PostgreSQL print plain digits whatever the scale of the
 * `numeric`, then the text reaches the driver untouched on both engines. Read the column with {@link parseAggregate}.
 * An aggregate of no row is zero, not `null`, and one that does not fit 64 bits fails on both engines.
 *
 * @param aggregate - Aggregate expression over integer columns, for example `eb.fn.sum("amount")`, or a difference of
 * such expressions.
 * @returns The expression to select, typed as the text that {@link parseAggregate} reads.
 */
export function aggregateAsText(aggregate: Expression<unknown>): RawBuilder<string> {
  return sql<string>`cast(cast(coalesce(${aggregate}, 0) as bigint) as text)`;
}

/**
 * Reads an aggregate selected with {@link aggregateAsText}.
 *
 * @param text - Text of the aggregate, as the database returned it.
 * @returns The exact integer, which may exceed 2^53 and be negative.
 * @throws {TypeError} When the text is not a decimal integer.
 */
export function parseAggregate(text: string): bigint {
  if (!INTEGER_TEXT.test(text)) {
    throw new TypeError(`The aggregate "${text}" is not a decimal integer.`);
  }

  return BigInt(text);
}
