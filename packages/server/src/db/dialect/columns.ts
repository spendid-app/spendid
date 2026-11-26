import { sql } from "kysely";
import type { ColumnDefinitionBuilder } from "kysely";
import type { DatabaseKind } from "../database";

/** Column declarations that differ between PostgreSQL and SQLite, given to each migration for its engine. */
export type DialectColumns = {
  /** Type of a boolean column: `boolean`, or `integer` holding 0 or 1, as better-auth declares its own. */
  readonly boolean: "boolean" | "integer";
  /** Type of a binary column. */
  readonly binary: "bytea" | "blob";
  /** Type of a date column of a better-auth table: `timestamptz`, or `date` holding ISO 8601 text. */
  readonly authDate: "timestamptz" | "date";
  /** Gives a date column of a better-auth table the default better-auth declares for it: none on SQLite. */
  readonly authDateDefault: (column: ColumnDefinitionBuilder) => ColumnDefinitionBuilder;
};

/** Column declarations of each engine. */
export const DIALECT_COLUMNS: Readonly<Record<DatabaseKind, DialectColumns>> = {
  postgres: {
    boolean: "boolean",
    binary: "bytea",
    authDate: "timestamptz",
    authDateDefault: (column) => column.defaultTo(sql`CURRENT_TIMESTAMP`),
  },
  sqlite: {
    boolean: "integer",
    binary: "blob",
    authDate: "date",
    authDateDefault: (column) => column,
  },
};
