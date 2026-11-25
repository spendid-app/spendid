import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { betterAuth } from "better-auth";
import type { BetterAuthOptions } from "better-auth";
import { getMigrations } from "better-auth/db/migration";
import { sql } from "kysely";
import { DATABASE_KINDS, openEmptyDatabase } from "./databases";
import type { TestDatabase } from "./databases";

const BASE_URL = "http://localhost:3000";

const SECRET_BYTES = 32;

const ACCOUNT = {
  email: "alice@example.org",
  password: "correct horse battery",
};

type UserRow = {
  id: string;
  email: string;
  display_name: string;
  email_verified: boolean | number;
};

const AUTH_OPTIONS = {
  baseURL: BASE_URL,
  emailAndPassword: { enabled: true },
  user: {
    modelName: "users",
    fields: {
      emailVerified: "email_verified",
      createdAt: "created_at",
      updatedAt: "updated_at",
    },
    additionalFields: {
      displayName: {
        type: "string",
        required: true,
        fieldName: "display_name",
      },
    },
  },
  session: {
    fields: {
      userId: "user_id",
      expiresAt: "expires_at",
      createdAt: "created_at",
      updatedAt: "updated_at",
      ipAddress: "ip_address",
      userAgent: "user_agent",
    },
  },
  advanced: { database: { generateId: () => Bun.randomUUIDv7() } },
  telemetry: { enabled: false },
} satisfies BetterAuthOptions;

function randomSecret(): string {
  return Buffer.from(crypto.getRandomValues(new Uint8Array(SECRET_BYTES))).toString("hex");
}

describe.each(DATABASE_KINDS)("better-auth on %s", (kind) => {
  let database: TestDatabase;

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
  });

  afterAll(async () => {
    await database.db.destroy();
  });

  test("creates its tables, signs up and signs in through the shared Kysely instance", async () => {
    const options = {
      ...AUTH_OPTIONS,
      secret: randomSecret(),
      database: {
        db: database.db,
        type: database.kind,
        transaction: true,
      },
    } satisfies BetterAuthOptions;
    const { runMigrations, toBeCreated } = await getMigrations(options);

    expect(toBeCreated.map((table) => table.table).toSorted()).toEqual(["account", "session", "users", "verification"]);
    await runMigrations();

    const auth = betterAuth(options);
    const signUp = await auth.api.signUpEmail({
      body: {
        ...ACCOUNT,
        name: "Alice",
        displayName: "Alice",
      },
    });
    const signIn = await auth.api.signInEmail({
      body: ACCOUNT,
      asResponse: true,
    });
    const { rows } = await sql<UserRow>`select id, email, display_name, email_verified from users`.execute(database.db);

    expect(signUp.user.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(signIn.status).toBe(200);
    expect(rows).toEqual([
      {
        id: signUp.user.id,
        email: ACCOUNT.email,
        display_name: "Alice",
        email_verified: kind === "postgres" ? false : 0,
      },
    ]);
  });
});
