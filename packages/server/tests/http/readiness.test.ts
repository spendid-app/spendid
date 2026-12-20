import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { sql } from "kysely";
import { openDatabase } from "../../src/db/database";
import type { OpenDatabase } from "../../src/db/database";
import { migrateToLatest } from "../../src/db/migrator";
import type { Database } from "../../src/db/schema";
import { writeTransaction } from "../../src/db/transaction";
import { readinessSchema } from "../../src/models/readiness";
import { READY_PATH } from "../../src/routes/readiness";
import { isReady } from "../../src/services/server/readiness";
import { createAccountsApp, createOfflineApp } from "../support/accounts";
import { DATABASE_KINDS, openEmptyDatabase } from "../db/databases";
import type { TestDatabase } from "../db/databases";
import { openUnreachableDatabase } from "../db/unreachable-database";
import { captureLogs, stopCapturingLogs } from "../support/logs";

/** Wait of the readiness check in the test of a database that does not answer, far below the one of production. */
const SHORT_TIMEOUT_MS = 200;

/** A PostgreSQL URL on a port where no server listens. */
const UNREACHABLE_POSTGRES_URL = "postgres://spendid:spendid@127.0.0.1:1/spendid_test";

const UNAVAILABLE_BODY = { status: "unavailable" };

/**
 * Calls the readiness route of an application with accounts.
 *
 * @param base - Test database the accounts are set up on.
 * @param database - Database the application reads; the test database itself by default.
 */
async function readinessOf(base: TestDatabase, database: OpenDatabase<Database> = base): Promise<Response> {
  return await createAccountsApp(base, { database }).request(READY_PATH);
}

describe("GET /ready on a database that never connects", () => {
  test("answers 503 with no detail", async () => {
    const response = await createOfflineApp().request(READY_PATH);

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual(UNAVAILABLE_BODY);
  });
});

describe.each(DATABASE_KINDS)("GET /ready on %s", (kind) => {
  let migrated: TestDatabase;
  let empty: TestDatabase;

  beforeAll(async () => {
    migrated = await openEmptyDatabase(kind);
    await migrateToLatest(migrated);
    empty = await openEmptyDatabase(kind);
  });

  afterAll(async () => {
    stopCapturingLogs();
    await migrated.destroy();
    await empty.destroy();
  });

  test("answers 200 when the database answers and is up to date", async () => {
    const response = await readinessOf(migrated);

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(readinessSchema.parse(await response.json())).toEqual({ status: "ready" });
  });

  test("answers 503 while migrations are pending", async () => {
    const response = await readinessOf(empty);

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual(UNAVAILABLE_BODY);
  });

  test("answers 503 when the database is down, and logs the cause without answering it", async () => {
    const logs = captureLogs("error");
    const response = await readinessOf(migrated, openUnreachableDatabase(kind));

    expect(response.status).toBe(503);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual(UNAVAILABLE_BODY);
    expect(logs.parsed().map((line) => line.message)).toContain(
      "The server is not ready: the database cannot be reached or its schema is not the one of the code.",
    );
  });
});

describe("GET /ready on postgres, server unreachable or stuck", () => {
  let migrated: TestDatabase;

  beforeAll(async () => {
    migrated = await openEmptyDatabase("postgres");
    await migrateToLatest(migrated);
  });

  afterAll(async () => {
    await migrated.destroy();
  });

  test("answers 503 when no server listens", async () => {
    const unreachable = openDatabase<Database>(UNREACHABLE_POSTGRES_URL);

    try {
      const response = await readinessOf(migrated, unreachable);

      expect(response.status).toBe(503);
      expect(await response.json()).toEqual(UNAVAILABLE_BODY);
    } finally {
      await unreachable.db.destroy();
    }
  });

  test("is not ready once the database takes longer than the timeout to answer", async () => {
    const released = Promise.withResolvers<void>();
    const locked = Promise.withResolvers<void>();
    const holder = writeTransaction(migrated.db, async (trx) => {
      await sql`lock table kysely_migration in access exclusive mode`.execute(trx);
      locked.resolve();
      await released.promise;
    });

    await locked.promise;

    try {
      expect(await isReady({ database: migrated, timeoutMs: SHORT_TIMEOUT_MS })).toBe(false);
    } finally {
      released.resolve();
      await holder;
    }

    expect(await isReady({ database: migrated })).toBe(true);
  });
});
