import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { betterAuth } from "better-auth";
import type { BetterAuthOptions } from "better-auth";
import { getMigrations } from "better-auth/db/migration";
import type { ColumnMetadata, Kysely } from "kysely";
import { migrateToLatest } from "../../src/db/migrator";
import type { Database } from "../../src/db/schema";
import { DATABASE_KINDS, openEmptyDatabase } from "./databases";
import type { TestDatabase } from "./databases";

const BASE_URL = "http://localhost:3000";

const SECRET_BYTES = 32;

const AUTH_TABLES = ["account", "session", "users", "verification"];

const ACCOUNT = {
  email: "alice@example.org",
  password: "correct horse battery",
};

type AuthColumn = Pick<ColumnMetadata, "name" | "dataType" | "isNullable" | "hasDefaultValue">;

type AuthTable = {
  readonly name: string;
  readonly columns: readonly AuthColumn[];
};

type AuthDatabaseOptions = {
  readonly db: Kysely<Database>;
  readonly type: TestDatabase["kind"];
  readonly transaction: true;
};

/** better-auth's tables mapped onto the columns of migration 0001: snake_case, `name` stored as `display_name`. */
const AUTH_OPTIONS = {
  baseURL: BASE_URL,
  emailAndPassword: { enabled: true },
  user: {
    modelName: "users",
    fields: {
      name: "display_name",
      emailVerified: "email_verified",
      createdAt: "created_at",
      updatedAt: "updated_at",
    },
    additionalFields: {
      locale: {
        type: "string",
        required: true,
        defaultValue: "en-US",
        fieldName: "locale",
      },
      avatarKey: {
        type: "string",
        required: false,
        input: false,
        fieldName: "avatar_key",
      },
      deletionRequestedAt: {
        type: "number",
        bigint: true,
        required: false,
        input: false,
        fieldName: "deletion_requested_at",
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
  account: {
    fields: {
      accountId: "account_id",
      providerId: "provider_id",
      userId: "user_id",
      accessToken: "access_token",
      refreshToken: "refresh_token",
      idToken: "id_token",
      accessTokenExpiresAt: "access_token_expires_at",
      refreshTokenExpiresAt: "refresh_token_expires_at",
      createdAt: "created_at",
      updatedAt: "updated_at",
    },
  },
  verification: {
    fields: {
      expiresAt: "expires_at",
      createdAt: "created_at",
      updatedAt: "updated_at",
    },
  },
  advanced: { database: { generateId: () => Bun.randomUUIDv7() } },
  telemetry: { enabled: false },
} satisfies BetterAuthOptions;

function randomSecret(): string {
  return Buffer.from(crypto.getRandomValues(new Uint8Array(SECRET_BYTES))).toString("hex");
}

function databaseOptions(database: TestDatabase): AuthDatabaseOptions {
  return {
    db: database.db,
    type: database.kind,
    transaction: true,
  };
}

async function readAuthTables(db: Kysely<Database>): Promise<AuthTable[]> {
  const tables = await db.introspection.getTables();

  return tables
    .filter((table) => AUTH_TABLES.includes(table.name))
    .map((table) => ({
      name: table.name,
      columns: table.columns
        .map(({ name, dataType, isNullable, hasDefaultValue }) => ({
          name,
          dataType,
          isNullable,
          hasDefaultValue,
        }))
        .toSorted((left, right) => left.name.localeCompare(right.name)),
    }))
    .toSorted((left, right) => left.name.localeCompare(right.name));
}

/** The only column default that migration 0001 adds to the columns of better-auth: the English locale. */
function withLocaleDefault(tables: readonly AuthTable[]): AuthTable[] {
  return tables.map((table) => ({
    name: table.name,
    columns: table.columns.map((column) =>
      table.name === "users" && column.name === "locale"
        ? {
            ...column,
            hasDefaultValue: true,
          }
        : column,
    ),
  }));
}

describe.each(DATABASE_KINDS)("better-auth on %s", (kind) => {
  let migrated: TestDatabase;
  let generated: TestDatabase;
  const warnings: string[] = [];
  const options = {
    ...AUTH_OPTIONS,
    secret: randomSecret(),
    logger: {
      level: "warn",
      log: (_level: string, message: string) => {
        warnings.push(message);
      },
    },
  } satisfies BetterAuthOptions;

  beforeAll(async () => {
    migrated = await openEmptyDatabase(kind);
    generated = await openEmptyDatabase(kind);
    await migrateToLatest(migrated);
  });

  afterAll(async () => {
    await migrated.destroy();
    await generated.destroy();
  });

  test("finds nothing to create, add or warn about in the schema of migration 0001", async () => {
    const plan = await getMigrations({
      ...options,
      database: databaseOptions(migrated),
    });

    expect({
      toBeCreated: plan.toBeCreated,
      toBeAdded: plan.toBeAdded,
      toBeAddedIndexes: plan.toBeAddedIndexes,
      schemaProblems: plan.schemaProblems,
      warnings,
    }).toEqual({
      toBeCreated: [],
      toBeAdded: [],
      toBeAddedIndexes: [],
      schemaProblems: [],
      warnings: [],
    });
  });

  test("migration 0001 gives its tables the columns that its own migration generates", async () => {
    const { runMigrations } = await getMigrations({
      ...options,
      database: databaseOptions(generated),
    });

    await runMigrations();

    const ours = await readAuthTables(migrated.db);

    expect(ours.map((table) => table.name)).toEqual(AUTH_TABLES);
    expect(ours).toEqual(withLocaleDefault(await readAuthTables(generated.db)));
  });

  test("signs up and signs in, with the name stored as the display name and the English locale", async () => {
    const auth = betterAuth({
      ...options,
      database: databaseOptions(migrated),
    });
    const signUp = await auth.api.signUpEmail({
      body: {
        ...ACCOUNT,
        name: "Alice",
      },
    });
    const signIn = await auth.api.signInEmail({
      body: ACCOUNT,
      asResponse: true,
    });
    const users = await migrated.db.selectFrom("users").select(["id", "email", "display_name", "locale"]).execute();

    expect(signUp.user.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(signIn.status).toBe(200);
    expect(users).toEqual([
      {
        id: signUp.user.id,
        email: ACCOUNT.email,
        display_name: "Alice",
        locale: "en-US",
      },
    ]);
  });
});
