import { afterAll, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { sql } from "kysely";
import { openDatabase } from "../../src/db/database";
import { DEFAULT_TEST_DATABASE_URL, readTestVars } from "../../src/utils/vars";

const COMPOSE_PATH = join(import.meta.dir, "..", "..", "..", "..", "docker", "compose.test.yaml");

const CONTAINER_PORT = 5432;

/** Major version of PostgreSQL the server supports. */
const POSTGRES_MAJOR = 18;

type ComposeService = {
  readonly image: string;
  readonly environment: Readonly<Record<string, string>>;
  readonly ports: readonly string[];
};

type ComposeFile = {
  readonly services: Readonly<Record<string, ComposeService>>;
};

type VersionRow = {
  readonly version: string;
};

function readPostgresService(): ComposeService {
  const compose = Bun.YAML.parse(readFileSync(COMPOSE_PATH, "utf8")) as ComposeFile;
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

  test("pins PostgreSQL 18 by version and digest", () => {
    expect(service.image).toMatch(new RegExp(`^postgres:${POSTGRES_MAJOR}\\.\\d+@sha256:[0-9a-f]{64}$`));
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
});
