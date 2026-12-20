import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { sql } from "kysely";
import { z } from "zod";
import { openDatabase } from "../../src/db/database";
import { DEFAULT_TEST_DATABASE_URL, readTestVars } from "../support/test-vars";
import { rejectionOf } from "../support/rejection";
import { openEmptyDatabase } from "./databases";

const COMPOSE_PATH = join(import.meta.dir, "..", "..", "..", "..", "docker", "compose.test.yaml");

const CONTAINER_PORT = 5432;

/** Connections a full pool opens at once. */
const POOL_CONNECTIONS = 10;

/** The test waits for the helper's timeout before the rejection, which is longer than the default of Bun. */
const LEFT_OPEN_TEST_TIMEOUT_MS = 10_000;

/** Major version of PostgreSQL the server supports. */
const POSTGRES_MAJOR = 19;

const composeFileParser = z.object({
  services: z.record(
    z.string(),
    z.object({ image: z.string(), environment: z.record(z.string(), z.string()), ports: z.array(z.string()) }),
  ),
});

type ComposeService = z.infer<typeof composeFileParser>["services"][string];

type VersionRow = {
  readonly version: string;
};

type NameRow = {
  readonly datname: string;
};

type CreateRoleRow = {
  readonly can_create: boolean;
};

type TableRow = {
  readonly table_name: string;
};

function readPostgresService(): ComposeService {
  const compose = composeFileParser.parse(Bun.YAML.parse(readFileSync(COMPOSE_PATH, "utf8")));
  const service = compose.services["postgres"];

  if (service === undefined) {
    throw new Error("The test compose file declares no postgres service.");
  }

  return service;
}

describe("test compose file", () => {
  const service = readPostgresService();

  test("serves the database of the default test URL", () => {
    const url = new URL(DEFAULT_TEST_DATABASE_URL);

    expect(service.environment).toEqual({
      POSTGRES_USER: url.username,
      POSTGRES_PASSWORD: url.password,
      POSTGRES_DB: url.pathname.slice(1),
    });
    expect(service.ports).toEqual([`127.0.0.1:${url.port}:${CONTAINER_PORT}`]);
  });

  test("pins PostgreSQL 19 by version and digest", () => {
    expect(service.image).toMatch(new RegExp(`^postgres:${POSTGRES_MAJOR}\\.\\d+@sha256:[0-9a-f]{64}$`));
  });
});

describe("test SQLite", () => {
  test("removes the folder of its database on destroy, even if no test queried it", async () => {
    const database = await openEmptyDatabase("sqlite");
    const folder = dirname(fileURLToPath(database.url.replace(/^sqlite:/, "file:")));

    expect(existsSync(folder)).toBe(true);
    await database.destroy();

    expect(existsSync(folder)).toBe(false);
  });
});

describe("test PostgreSQL", () => {
  const { db } = openDatabase<unknown>(readTestVars().TEST_DATABASE_URL);

  afterAll(async () => {
    await db.destroy();
  });

  test("answers a query with the supported major version", async () => {
    const { rows } = await sql<VersionRow>`select current_setting('server_version') as version`.execute(db);

    expect(rows[0]?.version).toStartWith(`${POSTGRES_MAJOR}.`);
  });

  test("lets its user create databases", async () => {
    const { rows } = await sql<CreateRoleRow>`
      select rolcreatedb or rolsuper as can_create from pg_roles where rolname = current_user
    `.execute(db);

    expect(rows[0]?.can_create).toBe(true);
  });

  async function databaseNames(): Promise<string[]> {
    const { rows } = await sql<NameRow>`select datname from pg_database`.execute(db);

    return rows.map((row) => row.datname);
  }

  test("gives each opened database its own random name ending in _test, and drops it on destroy", async () => {
    const first = await openEmptyDatabase("postgres");
    const second = await openEmptyDatabase("postgres");
    const names = [first, second].map((database) => new URL(database.url).pathname.slice(1));

    expect(names[0]).not.toBe(names[1]);

    const accessPoint = new URL(readTestVars().TEST_DATABASE_URL).pathname.slice(1);
    const existing = await databaseNames();

    for (const name of names) {
      expect(name).toEndWith("_test");
      expect(name).not.toBe(accessPoint);
      expect(existing).toContain(name);
    }

    await sql`create table only_in_first (id integer)`.execute(first.db);

    const { rows } = await sql<TableRow>`
      select table_name from information_schema.tables where table_schema = 'public'
    `.execute(second.db);

    expect(rows).toEqual([]);

    await first.destroy();
    await second.destroy();

    const remaining = await databaseNames();

    for (const name of names) {
      expect(remaining).not.toContain(name);
    }
  });

  test("drops a database whose pool has opened many connections", async () => {
    const database = await openEmptyDatabase("postgres");

    await Promise.all(Array.from({ length: POOL_CONNECTIONS }, () => sql`select pg_sleep(0.01)`.execute(database.db)));
    await database.destroy();

    expect(await databaseNames()).not.toContain(new URL(database.url).pathname.slice(1));
  });

  test(
    "refuses to drop a database a test left a connection open on, until it is closed",
    async () => {
      const database = await openEmptyDatabase("postgres");
      const name = new URL(database.url).pathname.slice(1);
      const leftOpen = openDatabase<unknown>(database.url);

      await sql`select 1`.execute(leftOpen.db);

      const message = String(await rejectionOf(database.destroy()));

      expect(message).toContain(`The test database ${name} still has 1 open connection(s)`);
      expect(message).toContain("Close every connection a test opens before calling destroy().");
      expect(await databaseNames()).toContain(name);

      await leftOpen.db.destroy();
      await database.destroy();

      expect(await databaseNames()).not.toContain(name);
    },
    LEFT_OPEN_TEST_TIMEOUT_MS,
  );

  test("refuses a URL whose database name does not end with _test", async () => {
    const refusal = openEmptyDatabase("postgres", {
      TEST_DATABASE_URL: "postgres://spendid:spendid@localhost:5433/spendid",
    });

    expect(String(await rejectionOf(refusal))).toContain("The test database name must end with _test.");
  });
});
