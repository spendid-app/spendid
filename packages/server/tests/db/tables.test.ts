import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Insertable, Kysely } from "kysely";
import { migrateToLatest } from "../../src/db/migrator";
import { BOOLEAN_COLUMNS } from "../../src/db/schema";
import type { Database } from "../../src/db/schema";
import { DATABASE_KINDS, openEmptyDatabase } from "./databases";
import type { TestDatabase } from "./databases";

const NOW = 1_764_000_000_000;

const NOW_ISO = new Date(NOW).toISOString();

const USER_ID = "0190a5c0-0000-7000-8000-000000000001";
const SESSION_ID = "0190a5c0-0000-7000-8000-000000000002";
const DEVICE_ID = "0190a5c0-0000-7000-8000-000000000003";
const GROUP_ID = "0190a5c0-0000-7000-8000-000000000004";
const PARTICIPANT_ID = "0190a5c0-0000-7000-8000-000000000005";
const CATEGORY_ID = "0190a5c0-0000-7000-8000-000000000006";
const EXPENSE_ID = "0190a5c0-0000-7000-8000-000000000007";
const OTHER_ID = "0190a5c0-0000-7000-8000-000000000008";

const AUTH_TABLES: ReadonlySet<keyof Database> = new Set(["users", "session", "account", "verification"]);

type FullRows = { [Table in keyof Database]: Required<Insertable<Database[Table]>> };

/** One row per table with every column set, so that a column missing from the type or the table fails a test. */
const ROWS = {
  users: {
    id: USER_ID,
    display_name: "Alice",
    email: "alice@example.org",
    email_verified: true,
    image: "https://example.org/alice.png",
    created_at: NOW_ISO,
    updated_at: NOW_ISO,
    locale: "fr-FR",
    avatar_key: "avatars/alice.webp",
    deletion_requested_at: NOW,
  },
  session: {
    id: SESSION_ID,
    expires_at: NOW_ISO,
    token: "session-token",
    created_at: NOW_ISO,
    updated_at: NOW_ISO,
    ip_address: "203.0.113.7",
    user_agent: "Firefox",
    user_id: USER_ID,
  },
  account: {
    id: OTHER_ID,
    account_id: USER_ID,
    provider_id: "credential",
    user_id: USER_ID,
    access_token: "access",
    refresh_token: "refresh",
    id_token: "id",
    access_token_expires_at: NOW_ISO,
    refresh_token_expires_at: NOW_ISO,
    scope: "openid",
    password: "hash",
    created_at: NOW_ISO,
    updated_at: NOW_ISO,
  },
  verification: {
    id: OTHER_ID,
    identifier: "alice@example.org",
    value: "code",
    expires_at: NOW_ISO,
    created_at: NOW_ISO,
    updated_at: NOW_ISO,
  },
  devices: {
    id: DEVICE_ID,
    user_id: USER_ID,
    session_id: SESSION_ID,
    label: "Phone",
    platform: "android",
    push_provider: "unifiedpush",
    push_endpoint: "https://push.example.org/1",
    push_keys: '{"p256dh":"key"}',
    last_seen_at: NOW,
    created_at: NOW,
  },
  groups: {
    id: GROUP_ID,
    title: "Trip",
    currency: "EUR",
    icon: "🏔️",
    description: "Alps",
    join_token: "join-token",
    change_seq: 1,
    min_valid_seq: 0,
    rev: 2,
    created_by: USER_ID,
    created_at: NOW,
    deleted_at: NOW,
  },
  participants: {
    id: PARTICIPANT_ID,
    group_id: GROUP_ID,
    name: "Alice",
    name_key: "alice",
    archived: true,
    anonymized: true,
    rev: 3,
  },
  memberships: {
    group_id: GROUP_ID,
    participant_id: PARTICIPANT_ID,
    user_id: USER_ID,
    role: "owner",
    joined_at: NOW,
    archived: true,
  },
  categories: {
    id: CATEGORY_ID,
    group_id: GROUP_ID,
    name: "Food",
    name_key: "food",
    icon: "🍕",
    position: 2,
    rev: 1,
  },
  expenses: {
    id: EXPENSE_ID,
    group_id: GROUP_ID,
    type: "expense",
    title: "Dinner",
    amount: 1_000_000_000_000,
    spent_at: "2026-11-26",
    category_id: CATEGORY_ID,
    description: "Pizza",
    split_method: "shares",
    created_by: USER_ID,
    rev: 1,
    created_at: NOW,
    updated_at: NOW,
    deleted_at: NOW,
  },
  expense_payers: {
    expense_id: EXPENSE_ID,
    group_id: GROUP_ID,
    participant_id: PARTICIPANT_ID,
    amount: 1_000_000_000_000,
  },
  expense_shares: {
    expense_id: EXPENSE_ID,
    group_id: GROUP_ID,
    participant_id: PARTICIPANT_ID,
    weight: 2,
    amount: 1_000_000_000_000,
  },
  media: {
    id: OTHER_ID,
    group_id: GROUP_ID,
    expense_id: EXPENSE_ID,
    mime: "image/webp",
    size: 1024,
    sha256: new Uint8Array(32).fill(7),
    storage_key: "media/receipt.webp",
    thumb_key: "media/receipt.thumb.webp",
    created_at: NOW,
  },
  change_log: {
    group_id: GROUP_ID,
    seq: 1,
    entry_id: OTHER_ID,
    entity: "expense",
    entity_id: EXPENSE_ID,
    op: "upsert",
    actor_user_id: USER_ID,
    summary: '{"title":"Dinner"}',
    created_at: NOW,
  },
  applied_mutations: {
    group_id: GROUP_ID,
    mutation_id: OTHER_ID,
    result: '{"status":"applied"}',
    request_digest: "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08",
    applied_at: NOW,
  },
  payment_methods: {
    id: OTHER_ID,
    user_id: USER_ID,
    kind: "iban",
    label: "Main account",
    value_encrypted: new Uint8Array([1, 2, 3]),
    key_version: 2,
    created_at: NOW,
  },
  payment_method_reads: {
    id: OTHER_ID,
    owner_user_id: USER_ID,
    reader_user_id: USER_ID,
    group_id: GROUP_ID,
    read_at: NOW,
  },
  push_deliveries: {
    device_id: DEVICE_ID,
    group_id: GROUP_ID,
    last_sent_seq: 1,
  },
  jobs: {
    id: OTHER_ID,
    type: "push",
    payload: '{"groupId":"g"}',
    run_at: NOW,
    state: "running",
    attempts: 1,
    locked_until: NOW,
    last_error: "The push service timed out.",
    created_at: NOW,
  },
} satisfies FullRows;

function isTable(name: string): name is keyof Database {
  return name in ROWS;
}

const TABLES = Object.keys(ROWS).filter(isTable);

/** Writes the rows in the order of their foreign keys. */
async function insertRows(db: Kysely<Database>): Promise<void> {
  await db.insertInto("users").values(ROWS.users).execute();
  await db.insertInto("session").values(ROWS.session).execute();
  await db.insertInto("account").values(ROWS.account).execute();
  await db.insertInto("verification").values(ROWS.verification).execute();
  await db.insertInto("devices").values(ROWS.devices).execute();
  await db.insertInto("groups").values(ROWS.groups).execute();
  await db.insertInto("participants").values(ROWS.participants).execute();
  await db.insertInto("memberships").values(ROWS.memberships).execute();
  await db.insertInto("categories").values(ROWS.categories).execute();
  await db.insertInto("expenses").values(ROWS.expenses).execute();
  await db.insertInto("expense_payers").values(ROWS.expense_payers).execute();
  await db.insertInto("expense_shares").values(ROWS.expense_shares).execute();
  await db.insertInto("media").values(ROWS.media).execute();
  await db.insertInto("change_log").values(ROWS.change_log).execute();
  await db.insertInto("applied_mutations").values(ROWS.applied_mutations).execute();
  await db.insertInto("payment_methods").values(ROWS.payment_methods).execute();
  await db.insertInto("payment_method_reads").values(ROWS.payment_method_reads).execute();
  await db.insertInto("push_deliveries").values(ROWS.push_deliveries).execute();
  await db.insertInto("jobs").values(ROWS.jobs).execute();
}

describe.each(DATABASE_KINDS)("tables on %s", (kind) => {
  let database: TestDatabase;

  /** A row as the driver reads it back: better-auth's dates and booleans keep the types of each engine. */
  function readBack(table: keyof Database): Record<string, unknown> {
    const row = Object.entries(ROWS[table]).map(([column, value]) => {
      if (!AUTH_TABLES.has(table)) {
        return [column, value];
      }

      if (value === NOW_ISO) {
        return [column, kind === "postgres" ? new Date(NOW) : NOW_ISO];
      }

      return [column, typeof value === "boolean" && kind === "sqlite" ? Number(value) : value];
    });

    return Object.fromEntries(row);
  }

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
    await insertRows(database.db);
  });

  afterAll(async () => {
    await database.destroy();
  });

  test("the migration creates exactly the tables of the Database type", async () => {
    const tables = await database.db.introspection.getTables();
    const names = tables.map((table) => table.name).filter((name) => name !== "migration_fingerprints");

    expect(names.toSorted()).toEqual(TABLES.toSorted());
  });

  test.each(TABLES)("%s is written and read back through the Database type, every column included", async (table) => {
    const rows: unknown[] = await database.db.selectFrom(table).selectAll().execute();

    expect(rows).toEqual([readBack(table)]);
  });

  describe("boolean columns", () => {
    const groupId = "0190a5c0-0000-7000-8000-000000000101";
    const participantId = "0190a5c0-0000-7000-8000-000000000102";

    beforeAll(async () => {
      await database.db
        .insertInto("groups")
        .values({
          id: groupId,
          title: "Booleans",
          currency: "EUR",
          join_token: groupId,
          created_at: NOW,
        })
        .execute();
    });

    test("read back their defaults as false, from a returning clause too", async () => {
      const inserted = await database.db
        .insertInto("participants")
        .values({
          id: participantId,
          group_id: groupId,
          name: "Bob",
          name_key: "bob",
        })
        .returning(["archived", "anonymized"])
        .executeTakeFirstOrThrow();
      const membership = await database.db
        .insertInto("memberships")
        .values({
          group_id: groupId,
          participant_id: participantId,
          user_id: USER_ID,
          joined_at: NOW,
        })
        .returning("archived")
        .executeTakeFirstOrThrow();

      expect(inserted).toEqual({
        archived: false,
        anonymized: false,
      });
      expect(membership).toEqual({ archived: false });
    });

    test("read back true and false as booleans", async () => {
      await database.db
        .updateTable("participants")
        .set({
          archived: true,
          anonymized: true,
        })
        .where("id", "=", participantId)
        .execute();

      const participant = await database.db
        .selectFrom("participants")
        .select(["archived", "anonymized"])
        .where("id", "=", participantId)
        .executeTakeFirstOrThrow();
      const memberships = await database.db.selectFrom("memberships").select("archived").orderBy("archived").execute();

      expect(participant).toEqual({
        archived: true,
        anonymized: true,
      });
      expect(memberships).toEqual([{ archived: false }, { archived: true }]);
    });

    test("name no column of better-auth's tables", async () => {
      const tables = await database.db.introspection.getTables();
      const authColumns = tables
        .filter((table) => isTable(table.name) && AUTH_TABLES.has(table.name))
        .flatMap((table) => table.columns.map((column) => column.name));
      const booleanNames: ReadonlySet<string> = new Set(Object.values(BOOLEAN_COLUMNS).flat());

      expect(authColumns.length).toBeGreaterThan(0);
      expect(authColumns.filter((name) => booleanNames.has(name))).toEqual([]);
    });

    if (kind === "postgres") {
      test("are every boolean column of spendid's tables", async () => {
        const tables = await database.db.introspection.getTables();
        const booleans = tables
          .filter((table) => isTable(table.name) && !AUTH_TABLES.has(table.name))
          .flatMap((table) =>
            table.columns
              .filter((column) => column.dataType === "bool")
              .map((column) => `${table.name}.${column.name}`),
          );
        const listed = Object.entries(BOOLEAN_COLUMNS).flatMap(([table, columns]) =>
          columns.map((column) => `${table}.${column}`),
        );

        expect(booleans.toSorted()).toEqual(listed.toSorted());
      });
    }
  });
});
