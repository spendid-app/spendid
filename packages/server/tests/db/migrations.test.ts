import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { rejectionOf } from "../rejection";
import { DATABASE_KINDS, EXAMPLE_MIGRATION_NAME, migrateExampleSchema, openEmptyDatabase } from "./databases";
import type { TestDatabase } from "./databases";
import type { ExampleSchema } from "./example-schema";

describe.each(DATABASE_KINDS)("example migration on %s", (kind) => {
  let database: TestDatabase<ExampleSchema>;

  beforeAll(async () => {
    database = await openEmptyDatabase<ExampleSchema>(kind);
  });

  afterAll(async () => {
    await database.destroy();
  });

  test("applies once, then has nothing left to apply", async () => {
    const first = await migrateExampleSchema(database.db);
    const second = await migrateExampleSchema(database.db);

    expect(first).toEqual([
      {
        migrationName: EXAMPLE_MIGRATION_NAME,
        direction: "Up",
        status: "Success",
      },
    ]);
    expect(second).toEqual([]);
  });

  test("creates the tables with their columns", async () => {
    const tables = await database.db.introspection.getTables();
    const columns = Object.fromEntries(
      tables.map((table) => [table.name, table.columns.map((column) => column.name).toSorted()]),
    );

    expect(columns).toMatchObject({
      groups: ["change_seq", "id"],
      change_log: ["created_at", "group_id", "seq"],
      applied_mutations: ["group_id", "mutation_id", "seq"],
    });
  });

  test("enforces the foreign key from the log to its group", async () => {
    const orphan = database.db
      .insertInto("change_log")
      .values({
        group_id: "0190a5c0-0000-7000-8000-00000000dead",
        seq: 1,
        created_at: Date.now(),
      })
      .execute();

    expect(await rejectionOf(orphan)).toBeInstanceOf(Error);
  });

  test("returns bigint columns as numbers", async () => {
    const id = "0190a5c0-0000-7000-8000-000000000002";
    const big = Number.MAX_SAFE_INTEGER;

    await database.db.insertInto("groups").values({ id }).execute();
    await database.db
      .insertInto("change_log")
      .values({
        group_id: id,
        seq: big,
        created_at: Date.now(),
      })
      .execute();

    const row = await database.db
      .selectFrom("change_log")
      .select(["seq", (eb) => eb.fn.countAll<number>().over().as("total")])
      .where("group_id", "=", id)
      .executeTakeFirstOrThrow();

    expect(row).toEqual({
      seq: big,
      total: 1,
    });
  });
});
