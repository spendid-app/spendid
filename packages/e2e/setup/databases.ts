import { Client } from "pg";

/** Access point of the test PostgreSQL when `TEST_DATABASE_URL` is not set, as in the server tests. */
const DEFAULT_TEST_DATABASE_URL = "postgres://spendid:spendid@localhost:5433/spendid_test";

/** Suffix of every test database, so that a run can never reach another one. */
const TEST_DATABASE_SUFFIX = "_test";

/** Empty PostgreSQL database of one server. */
export type ServerDatabase = {
  readonly url: string;
  /** Drops the database, with the connections that a stopped server left. */
  readonly drop: () => Promise<void>;
};

function adminUrl(): string {
  const url = process.env["TEST_DATABASE_URL"] ?? DEFAULT_TEST_DATABASE_URL;

  if (!new URL(url).pathname.endsWith(TEST_DATABASE_SUFFIX)) {
    throw new Error(`The database name of TEST_DATABASE_URL must end with ${TEST_DATABASE_SUFFIX}.`);
  }

  return url;
}

async function administer(statement: string): Promise<void> {
  const client = new Client({ connectionString: adminUrl() });

  await client.connect();

  try {
    await client.query(statement);
  } finally {
    await client.end();
  }
}

/**
 * Creates an empty database with a random name on the server of `TEST_DATABASE_URL`.
 *
 * @returns The database, to drop at the end of the run.
 */
export async function createServerDatabase(): Promise<ServerDatabase> {
  const name = `spendid_e2e_${crypto.randomUUID().replaceAll("-", "")}${TEST_DATABASE_SUFFIX}`;
  const url = new URL(adminUrl());

  await administer(`create database ${name}`);
  url.pathname = `/${name}`;

  return { url: url.href, drop: async () => await administer(`drop database if exists ${name} with (force)`) };
}
