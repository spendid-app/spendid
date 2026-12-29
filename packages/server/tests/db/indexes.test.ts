import { ACTIVITY_PAGE_SIZE } from "@spendid/shared";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { CompiledQuery, sql } from "kysely";
import type { Compilable, Kysely } from "kysely";
import { migrateToLatest } from "../../src/db/migrator";
import type { Database } from "../../src/db/schema";
import { participantBalancesQuery } from "../../src/repositories/balances";
import { DATABASE_KINDS, openEmptyDatabase } from "./databases";
import type { TestDatabase } from "./databases";

const ID = "0190a5c0-0000-7000-8000-000000000001";

const OTHER_ID = "0190a5c0-0000-7000-8000-000000000002";

const NOW = 1_764_000_000_000;

const ACCESS_LOG_PAGE = 20;

type Lookup = readonly [index: string, query: (db: Kysely<Database>) => Compilable];

/** How each database says that it answers from an index alone, without reading the table. */
const INDEX_ALONE = { sqlite: "USING COVERING INDEX", postgres: "Index Only Scan using" } as const;

/**
 * How each database says that it looks up the deleted expenses of a group.
 *
 * Only SQLite tells whether the group leads the index: PostgreSQL shows the same condition for a scan of all of it.
 */
const DELETED_EXPENSES_LOOKUP = {
  sqlite: "INDEX expenses_deleted (group_id=?",
  postgres: "Index Scan using expenses_deleted",
} as const;

/** The common lookups of the server, each with the index that spares it a scan of its whole table. */
const LOOKUPS: readonly Lookup[] = [
  ["memberships_user", (db) => db.selectFrom("memberships").select("group_id").where("user_id", "=", ID)],
  [
    "payment_methods_user",
    (db) => db.selectFrom("payment_methods").select("id").where("user_id", "=", ID).orderBy("created_at").orderBy("id"),
  ],
  [
    "payment_method_reads_owner",
    (db) =>
      db
        .selectFrom("payment_method_reads")
        .select(["id", "read_at"])
        .where("owner_user_id", "=", ID)
        .orderBy("read_at", "desc")
        .orderBy("id", "desc")
        .limit(ACCESS_LOG_PAGE),
  ],
  [
    "change_log_entity",
    (db) =>
      db
        .selectFrom("change_log")
        .select("seq")
        .where("group_id", "=", ID)
        .where("entity", "=", "expense")
        .where("entity_id", "=", OTHER_ID),
  ],
  [
    "change_log_entity",
    (db) =>
      db
        .selectFrom("change_log")
        .select("seq")
        .where("group_id", "=", ID)
        .where("entity", "=", "expense")
        .where("entity_id", "=", OTHER_ID)
        .orderBy("seq", "desc")
        .limit(ACTIVITY_PAGE_SIZE + 1),
  ],
  [
    "change_log_time",
    (db) =>
      db
        .selectFrom("change_log")
        .select("created_at")
        .where("group_id", "=", ID)
        .where("created_at", "<=", NOW)
        .orderBy("created_at", "desc")
        .orderBy("seq", "desc")
        .limit(1)
        .offset(ACTIVITY_PAGE_SIZE + 1),
  ],
  [
    "change_log_time",
    (db) =>
      db
        .selectFrom("change_log")
        .select("seq")
        .where("group_id", "in", [ID, OTHER_ID])
        .where("created_at", ">=", NOW - 1)
        .where("created_at", "<=", NOW)
        .orderBy("created_at", "desc")
        .orderBy("seq", "desc")
        .orderBy("group_id", "desc")
        .limit(ACTIVITY_PAGE_SIZE + 1),
  ],
  ["applied_mutations_applied_at", (db) => db.deleteFrom("applied_mutations").where("applied_at", "<", NOW)],
  [
    "expenses_deleted",
    (db) => db.selectFrom("expenses").select("group_id").distinct().where("deleted_at", "<", NOW).orderBy("group_id"),
  ],
  [
    "expense_payers_participant",
    (db) =>
      db
        .selectFrom("expense_payers")
        .select("amount")
        .where("group_id", "=", ID)
        .where("participant_id", "=", OTHER_ID),
  ],
  [
    "expense_shares_participant",
    (db) =>
      db
        .selectFrom("expense_shares")
        .select("amount")
        .where("group_id", "=", ID)
        .where("participant_id", "=", OTHER_ID),
  ],
  ["groups_deleted", (db) => db.selectFrom("groups").select("id").where("deleted_at", "<", NOW).orderBy("id")],
];

describe.each(DATABASE_KINDS)("indexes of the schema on %s", (kind) => {
  let database: TestDatabase;

  /** Returns, as text, how the database would run a query. */
  async function explain(executor: Kysely<Database>, query: Compilable): Promise<string> {
    const compiled = query.compile();
    const prefix = kind === "postgres" ? "explain" : "explain query plan";
    const { rows } = await executor.executeQuery(
      CompiledQuery.raw(`${prefix} ${compiled.sql}`, [...compiled.parameters]),
    );

    return rows.flatMap((row) => (typeof row === "object" && row !== null ? Object.values(row) : [])).join("\n");
  }

  /** Returns how the database would run a query; on PostgreSQL, the scans it prefers on an empty table are ruled out. */
  async function queryPlan(query: Compilable): Promise<string> {
    if (kind === "sqlite") {
      return await explain(database.db, query);
    }

    return await database.db.transaction().execute(async (trx) => {
      await sql`set local enable_seqscan = off`.execute(trx);
      await sql`set local enable_bitmapscan = off`.execute(trx);

      return await explain(trx, query);
    });
  }

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
  });

  afterAll(async () => {
    await database.destroy();
  });

  test.each(LOOKUPS)("a lookup uses %s", async (index, query) => {
    expect(await queryPlan(query(database.db))).toContain(index);
  });

  test.each(["expense_payers_participant", "expense_shares_participant"])(
    "the balances of a group are summed from %s alone",
    async (index) => {
      const plan = await queryPlan(participantBalancesQuery(database.db, ID));

      expect(plan).toContain(`${INDEX_ALONE[kind]} ${index}`);

      // PostgreSQL may rightly find the parts of the deleted expenses by this index; SQLite would read the whole group.
      if (kind === "sqlite") {
        expect(plan).not.toContain(`USING INDEX ${index}`);
      }
    },
  );

  test("the balances of a group read its own deleted expenses only", async () => {
    expect(await queryPlan(participantBalancesQuery(database.db, ID))).toContain(DELETED_EXPENSES_LOOKUP[kind]);
  });
});
