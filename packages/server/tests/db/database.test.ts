import { Database } from "bun:sqlite";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { fileURLToPath } from "node:url";
import { sql } from "kysely";
import { openDatabase } from "../../src/db/database";
import { parseInt8 } from "../../src/db/dialect/postgres";
import { readVars } from "../../src/utils/vars";
import { captureLogs, stopCapturingLogs } from "../logs";
import { rejectionOf } from "../rejection";
import { withRequiredVars } from "../required-vars";
import { openEmptyDatabase } from "./databases";
import type { TestDatabase } from "./databases";

type PragmaRow = Record<string, string | number>;

/** Settings every SQLite connection must have, as SQLite reports them (`synchronous = normal` is 1). */
const EXPECTED_PRAGMAS: Readonly<Record<string, string | number>> = {
  journal_mode: "wal",
  foreign_keys: 1,
  busy_timeout: 5000,
  synchronous: 1,
};

describe("openDatabase", () => {
  test("refuses a URL that is neither PostgreSQL nor SQLite", () => {
    expect(() => openDatabase("mysql://localhost/spendid")).toThrow(
      "The database URL must start with postgres://, postgresql:// or sqlite://.",
    );
  });

  test("opens PostgreSQL lazily, without connecting", async () => {
    const { db, kind } = openDatabase("postgres://localhost:1/unreachable_test");

    expect(kind).toBe("postgres");
    await db.destroy();
  });
});

/** Log line of an idle connection of the pool that PostgreSQL closed. */
const IDLE_CONNECTION_CLOSED = "PostgreSQL closed an idle connection of the pool.";

/** Longest wait for the pool to notice that PostgreSQL closed one of its connections. */
const CLOSED_CONNECTION_DEADLINE_MS = 3000;

const POLL_INTERVAL_MS = 10;

async function waitFor(
  condition: () => boolean,
  deadline: number = Date.now() + CLOSED_CONNECTION_DEADLINE_MS,
): Promise<void> {
  if (condition()) {
    return;
  }

  if (Date.now() >= deadline) {
    throw new Error("The condition did not hold before the deadline.");
  }

  await Bun.sleep(POLL_INTERVAL_MS);

  return await waitFor(condition, deadline);
}

/** Pool size of the test, smaller than the number of queries it runs at once. */
const TEST_POOL_SIZE = 2;

const CONCURRENT_QUERIES = 6;

describe("PostgreSQL pool", () => {
  let database: TestDatabase;

  beforeAll(async () => {
    database = await openEmptyDatabase("postgres");
  });

  afterAll(async () => {
    await database.destroy();
  });

  test("survives PostgreSQL closing an idle connection, logs it, and reconnects for the next query", async () => {
    const logs = captureLogs("error");
    const { db } = openDatabase<unknown>(database.url);

    try {
      const { rows } = await sql<{ pid: number }>`select pg_backend_pid() as pid`.execute(db);

      await sql`select pg_terminate_backend(${rows[0]?.pid ?? 0})`.execute(database.db);
      await waitFor(() => logs.parsed().some((line) => line.message === IDLE_CONNECTION_CLOSED));

      const after = await sql<{ pid: number }>`select pg_backend_pid() as pid`.execute(db);

      expect(after.rows[0]?.pid).not.toBe(rows[0]?.pid);
    } finally {
      stopCapturingLogs();
      await db.destroy();
    }
  });

  test("opens at most POSTGRES_POOL_SIZE connections", async () => {
    const vars = readVars(withRequiredVars({ POSTGRES_POOL_SIZE: String(TEST_POOL_SIZE) }));
    const { db } = openDatabase<unknown>(database.url, { postgresPoolSize: vars.POSTGRES_POOL_SIZE });

    try {
      const results = await Promise.all(
        Array.from(
          { length: CONCURRENT_QUERIES },
          async () => await sql<{ pid: number }>`select pg_backend_pid() as pid, pg_sleep(0.05)`.execute(db),
        ),
      );
      const backends = new Set(results.map((result) => result.rows[0]?.pid));

      expect(backends.size).toBe(TEST_POOL_SIZE);
    } finally {
      await db.destroy();
    }
  });
});

describe("SQLite connection", () => {
  let database: TestDatabase;

  beforeAll(async () => {
    database = await openEmptyDatabase("sqlite");
  });

  afterAll(async () => {
    await database.destroy();
  });

  test("applies the connection settings", async () => {
    const names = Object.keys(EXPECTED_PRAGMAS);
    const results = await Promise.all(
      names.map((name) => sql<PragmaRow>`select * from ${sql.raw(`pragma_${name}`)}`.execute(database.db)),
    );
    const actual = Object.fromEntries(
      names.map((name, index) => [name, Object.values(results[index]?.rows[0] ?? {})[0]]),
    );

    expect(actual).toEqual(EXPECTED_PRAGMAS);
  });

  test.each([
    ["a string", "spendid", "spendid"],
    ["a number", 42, 42],
    ["a bigint", 42n, 42],
    ["a boolean", true, 1],
    ["null", null, null],
  ])("binds %s", async (_type, value, stored) => {
    const { rows } = await sql<{ value: unknown }>`select ${value} as value`.execute(database.db);

    expect(rows).toEqual([{ value: stored }]);
  });

  test("binds bytes", async () => {
    const { rows } = await sql<{ value: unknown }>`select ${new Uint8Array([1, 2, 3])} as value`.execute(database.db);

    expect(rows).toEqual([{ value: new Uint8Array([1, 2, 3]) }]);
  });

  test("refuses a parameter that SQLite cannot bind", async () => {
    const reason = await rejectionOf(sql`select ${new Date()} as value`.execute(database.db));

    expect(reason).toBeInstanceOf(TypeError);
  });

  test("starts transactions with the write lock, even before their first write", async () => {
    const other = new Database(fileURLToPath(database.url.replace(/^sqlite:/, "file:")));

    try {
      await database.db.transaction().execute(async (trx) => {
        await sql`select 1`.execute(trx);

        expect(() => other.run("begin immediate")).toThrow("database is locked");
      });
    } finally {
      other.close();
    }
  });
});

describe("parseInt8", () => {
  test("converts a PostgreSQL bigint to a number", () => {
    expect(parseInt8("0")).toBe(0);
    expect(parseInt8("-42")).toBe(-42);
    expect(parseInt8(String(Number.MAX_SAFE_INTEGER))).toBe(Number.MAX_SAFE_INTEGER);
  });

  test("refuses a bigint that a number cannot hold exactly", () => {
    expect(() => parseInt8("9007199254740993")).toThrow(RangeError);
    expect(() => parseInt8("-9223372036854775808")).toThrow(RangeError);
  });
});
