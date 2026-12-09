import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { migrateToLatest } from "../../src/db/migrator";
import { DATABASE_KINDS, openEmptyDatabase } from "./databases";
import type { TestDatabase } from "./databases";

const NOW = 1_764_000_000_000;

describe.each(DATABASE_KINDS)("integer columns on %s", (kind) => {
  let database: TestDatabase;

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
  });

  afterAll(async () => {
    await database.destroy();
  });

  test("returns bigint columns as numbers", async () => {
    const id = "0190a5c0-0000-7000-8000-000000000002";
    const big = Number.MAX_SAFE_INTEGER;

    await database.db
      .insertInto("groups")
      .values({ id, title: "Trip", currency: "EUR", join_token: id, created_at: NOW })
      .execute();
    await database.db
      .insertInto("change_log")
      .values({
        group_id: id,
        seq: big,
        entry_id: crypto.randomUUID(),
        entity: "expense",
        entity_id: id,
        op: "upsert",
        actor_user_id: null,
        summary: "{}",
        created_at: NOW,
      })
      .execute();

    const row = await database.db
      .selectFrom("change_log")
      .select(["seq", (eb) => eb.fn.countAll<number>().over().as("total")])
      .where("group_id", "=", id)
      .executeTakeFirstOrThrow();

    expect(row).toEqual({ seq: big, total: 1 });
  });
});
