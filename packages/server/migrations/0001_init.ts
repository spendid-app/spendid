import { sql } from "kysely";
import type { Kysely, RawBuilder } from "kysely";
import type { DialectColumns } from "../src/db/dialect/columns";

// A published migration never changes, so it keeps the values of its time instead of importing shared constants.

type Length = {
  readonly min: number;
  readonly max: number;
};

const DISPLAY_NAME_LENGTH: Length = { min: 1, max: 60 };
const GROUP_TITLE_LENGTH: Length = { min: 1, max: 80 };
const PARTICIPANT_NAME_LENGTH: Length = { min: 1, max: 60 };
const CATEGORY_NAME_LENGTH: Length = { min: 1, max: 40 };
const EXPENSE_TITLE_LENGTH: Length = { min: 1, max: 128 };
const DESCRIPTION_MAX_LENGTH = 1024;
const CURRENCY_CODE_LENGTH = 3;
const MAX_AMOUNT_MINOR = 1_000_000_000_000;
const DEFAULT_LOCALE = "en-US";

// SQLite cannot alter a check constraint without rebuilding its table: only the lists of values that no later version
// extends are checked here. The others (platform, push provider, member role, expense type, split method, image type,
// change entity, payment method kind) are checked by the server alone.
const CHANGE_OPS = ["upsert", "delete"];
const JOB_STATES = ["queued", "running", "done", "failed"];

function lengthWithin(column: string, length: Length): RawBuilder<boolean> {
  return sql<boolean>`length(${sql.ref(column)}) between ${sql.lit(length.min)} and ${sql.lit(length.max)}`;
}

function lengthAtMost(column: string, max: number): RawBuilder<boolean> {
  return sql<boolean>`length(${sql.ref(column)}) <= ${sql.lit(max)}`;
}

function oneOf(column: string, values: readonly string[]): RawBuilder<boolean> {
  return sql<boolean>`${sql.ref(column)} in (${sql.join(values.map((value) => sql.lit(value)))})`;
}

/** better-auth's tables as its CLI generates them, with `name` mapped to `display_name` and spendid's user fields. */
async function createAuthTables(db: Kysely<unknown>, columns: DialectColumns): Promise<void> {
  await db.schema
    .createTable("users")
    .addColumn("id", "text", (column) => column.notNull().primaryKey())
    .addColumn("display_name", "text", (column) =>
      column.notNull().check(lengthWithin("display_name", DISPLAY_NAME_LENGTH)),
    )
    .addColumn("email", "text", (column) => column.notNull().unique())
    .addColumn("email_verified", columns.boolean, (column) => column.notNull())
    .addColumn("image", "text")
    .addColumn("created_at", columns.authDate, (column) => columns.authDateDefault(column.notNull()))
    .addColumn("updated_at", columns.authDate, (column) => columns.authDateDefault(column.notNull()))
    .addColumn("locale", "text", (column) => column.notNull().defaultTo(DEFAULT_LOCALE))
    .addColumn("avatar_key", "text")
    .addColumn("deletion_requested_at", "bigint")
    .execute();
  await db.schema
    .createTable("session")
    .addColumn("id", "text", (column) => column.notNull().primaryKey())
    .addColumn("expires_at", columns.authDate, (column) => column.notNull())
    .addColumn("token", "text", (column) => column.notNull().unique())
    .addColumn("created_at", columns.authDate, (column) => columns.authDateDefault(column.notNull()))
    .addColumn("updated_at", columns.authDate, (column) => column.notNull())
    .addColumn("ip_address", "text")
    .addColumn("user_agent", "text")
    .addColumn("user_id", "text", (column) => column.notNull().references("users.id").onDelete("cascade"))
    .execute();
  await db.schema
    .createTable("account")
    .addColumn("id", "text", (column) => column.notNull().primaryKey())
    .addColumn("account_id", "text", (column) => column.notNull())
    .addColumn("provider_id", "text", (column) => column.notNull())
    .addColumn("user_id", "text", (column) => column.notNull().references("users.id").onDelete("cascade"))
    .addColumn("access_token", "text")
    .addColumn("refresh_token", "text")
    .addColumn("id_token", "text")
    .addColumn("access_token_expires_at", columns.authDate)
    .addColumn("refresh_token_expires_at", columns.authDate)
    .addColumn("scope", "text")
    .addColumn("password", "text")
    .addColumn("created_at", columns.authDate, (column) => columns.authDateDefault(column.notNull()))
    .addColumn("updated_at", columns.authDate, (column) => column.notNull())
    .execute();
  await db.schema
    .createTable("verification")
    .addColumn("id", "text", (column) => column.notNull().primaryKey())
    .addColumn("identifier", "text", (column) => column.notNull())
    .addColumn("value", "text", (column) => column.notNull())
    .addColumn("expires_at", columns.authDate, (column) => column.notNull())
    .addColumn("created_at", columns.authDate, (column) => columns.authDateDefault(column.notNull()))
    .addColumn("updated_at", columns.authDate, (column) => columns.authDateDefault(column.notNull()))
    .execute();
  await db.schema.createIndex("session_user_id_idx").on("session").column("user_id").execute();
  await db.schema.createIndex("account_user_id_idx").on("account").column("user_id").execute();
  await db.schema.createIndex("verification_identifier_idx").on("verification").column("identifier").execute();
}

async function createDevices(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable("devices")
    .addColumn("id", "text", (column) => column.notNull().primaryKey())
    .addColumn("user_id", "text", (column) => column.notNull().references("users.id").onDelete("cascade"))
    .addColumn("session_id", "text", (column) => column.notNull().unique().references("session.id").onDelete("cascade"))
    .addColumn("label", "text", (column) => column.notNull())
    .addColumn("platform", "text", (column) => column.notNull())
    .addColumn("push_provider", "text")
    .addColumn("push_endpoint", "text")
    .addColumn("push_keys", "text")
    .addColumn("last_seen_at", "bigint")
    .addColumn("created_at", "bigint", (column) => column.notNull())
    .execute();
}

async function createGroups(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable("groups")
    .addColumn("id", "text", (column) => column.notNull().primaryKey())
    .addColumn("title", "text", (column) => column.notNull().check(lengthWithin("title", GROUP_TITLE_LENGTH)))
    .addColumn("currency", "text", (column) =>
      column.notNull().check(sql`length(currency) = ${sql.lit(CURRENCY_CODE_LENGTH)}`),
    )
    .addColumn("icon", "text")
    .addColumn("description", "text", (column) => column.check(lengthAtMost("description", DESCRIPTION_MAX_LENGTH)))
    .addColumn("join_token", "text", (column) => column.notNull().unique())
    .addColumn("change_seq", "bigint", (column) => column.notNull().defaultTo(0))
    .addColumn("min_valid_seq", "bigint", (column) => column.notNull().defaultTo(0))
    .addColumn("rev", "integer", (column) => column.notNull().defaultTo(1))
    .addColumn("created_by", "text", (column) => column.references("users.id").onDelete("set null"))
    .addColumn("created_at", "bigint", (column) => column.notNull())
    .addColumn("deleted_at", "bigint")
    .execute();
  await db.schema
    .createIndex("groups_deleted")
    .on("groups")
    .columns(["id", "deleted_at"])
    .where(sql.ref("deleted_at"), "is not", null)
    .execute();
}

async function createParticipants(db: Kysely<unknown>, columns: DialectColumns): Promise<void> {
  await db.schema
    .createTable("participants")
    .addColumn("id", "text", (column) => column.notNull())
    .addColumn("group_id", "text", (column) => column.notNull().references("groups.id").onDelete("cascade"))
    .addColumn("name", "text", (column) => column.notNull().check(lengthWithin("name", PARTICIPANT_NAME_LENGTH)))
    .addColumn("name_key", "text", (column) => column.notNull())
    .addColumn("archived", columns.boolean, (column) => column.notNull().defaultTo(false))
    .addColumn("rev", "integer", (column) => column.notNull().defaultTo(1))
    .addPrimaryKeyConstraint("participants_pkey", ["id", "group_id"])
    .execute();
  await db.schema
    .createIndex("participants_name_key")
    .on("participants")
    .columns(["group_id", "name_key"])
    .unique()
    .where(sql.ref("archived"), "=", false)
    .execute();
}

async function createMemberships(db: Kysely<unknown>, columns: DialectColumns): Promise<void> {
  await db.schema
    .createTable("memberships")
    .addColumn("group_id", "text", (column) => column.notNull().references("groups.id").onDelete("cascade"))
    .addColumn("participant_id", "text")
    .addColumn("user_id", "text", (column) => column.notNull().references("users.id").onDelete("cascade"))
    .addColumn("role", "text", (column) => column.notNull().defaultTo("member"))
    .addColumn("joined_at", "bigint", (column) => column.notNull())
    .addColumn("archived", columns.boolean, (column) => column.notNull().defaultTo(false))
    .addPrimaryKeyConstraint("memberships_pkey", ["group_id", "user_id"])
    .addUniqueConstraint("memberships_group_id_participant_id_key", ["group_id", "participant_id"])
    .addForeignKeyConstraint(
      "memberships_participant_id_group_id_fkey",
      ["participant_id", "group_id"],
      "participants",
      ["id", "group_id"],
    )
    .execute();
  await db.schema.createIndex("memberships_user").on("memberships").column("user_id").execute();
}

async function createCategories(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable("categories")
    .addColumn("id", "text", (column) => column.notNull())
    .addColumn("group_id", "text", (column) => column.notNull().references("groups.id").onDelete("cascade"))
    .addColumn("name", "text", (column) => column.notNull().check(lengthWithin("name", CATEGORY_NAME_LENGTH)))
    .addColumn("name_key", "text", (column) => column.notNull())
    .addColumn("icon", "text", (column) => column.notNull())
    .addColumn("position", "integer", (column) => column.notNull().defaultTo(0))
    .addColumn("rev", "integer", (column) => column.notNull().defaultTo(1))
    .addPrimaryKeyConstraint("categories_pkey", ["id", "group_id"])
    .execute();
  await db.schema
    .createIndex("categories_name_key")
    .on("categories")
    .columns(["group_id", "name_key"])
    .unique()
    .execute();
}

/** Deleting a category used by an expense fails: the application resets the category of its expenses first. */
async function createExpenses(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable("expenses")
    .addColumn("id", "text", (column) => column.notNull())
    .addColumn("group_id", "text", (column) => column.notNull().references("groups.id").onDelete("cascade"))
    .addColumn("type", "text", (column) => column.notNull())
    .addColumn("title", "text", (column) => column.notNull().check(lengthWithin("title", EXPENSE_TITLE_LENGTH)))
    .addColumn("amount", "bigint", (column) =>
      column.notNull().check(sql`amount > 0 and amount <= ${sql.lit(MAX_AMOUNT_MINOR)}`),
    )
    .addColumn("spent_at", "text", (column) => column.notNull())
    .addColumn("category_id", "text")
    .addColumn("description", "text", (column) => column.check(lengthAtMost("description", DESCRIPTION_MAX_LENGTH)))
    .addColumn("split_method", "text", (column) => column.notNull())
    .addColumn("created_by", "text")
    .addColumn("rev", "integer", (column) => column.notNull().defaultTo(1))
    .addColumn("created_at", "bigint", (column) => column.notNull())
    .addColumn("updated_at", "bigint", (column) => column.notNull())
    .addColumn("deleted_at", "bigint")
    .addPrimaryKeyConstraint("expenses_pkey", ["id", "group_id"])
    .addForeignKeyConstraint("expenses_category_id_group_id_fkey", ["category_id", "group_id"], "categories", [
      "id",
      "group_id",
    ])
    .execute();
  await db.schema
    .createIndex("expenses_group_date")
    .on("expenses")
    .columns(["group_id", "spent_at desc"])
    .where(sql.ref("deleted_at"), "is", null)
    .execute();
  await db.schema
    .createIndex("expenses_deleted")
    .on("expenses")
    .columns(["deleted_at", "group_id"])
    .where(sql.ref("deleted_at"), "is not", null)
    .execute();
  await db.schema
    .createIndex("expenses_created_by")
    .on("expenses")
    .column("created_by")
    .where(sql.ref("created_by"), "is not", null)
    .execute();
}

/**
 * Payers and shares repeat the group of their expense, and are keyed by it.
 *
 * Their participant must then belong to that group, and two groups may hold an expense and a participant with the
 * same identifiers. They also cascade from the group itself: on PostgreSQL, deleting a group checks that no row still references its
 * deleted participants before the cascade through the expenses reaches the payers and shares.
 *
 * Their key starts with the expense, hence their index by participant: without it, looking up one participant reads
 * every payer and share of the group. The index holds the amount too, so that the balances of a group are summed from
 * the index alone.
 */
async function createExpenseParts(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable("expense_payers")
    .addColumn("expense_id", "text", (column) => column.notNull())
    .addColumn("group_id", "text", (column) => column.notNull().references("groups.id").onDelete("cascade"))
    .addColumn("participant_id", "text", (column) => column.notNull())
    .addColumn("amount", "bigint", (column) => column.notNull().check(sql`amount > 0`))
    .addPrimaryKeyConstraint("expense_payers_pkey", ["group_id", "expense_id", "participant_id"])
    .addForeignKeyConstraint(
      "expense_payers_expense_id_group_id_fkey",
      ["expense_id", "group_id"],
      "expenses",
      ["id", "group_id"],
      (constraint) => constraint.onDelete("cascade"),
    )
    .addForeignKeyConstraint(
      "expense_payers_participant_id_group_id_fkey",
      ["participant_id", "group_id"],
      "participants",
      ["id", "group_id"],
    )
    .execute();
  await db.schema
    .createIndex("expense_payers_participant")
    .on("expense_payers")
    .columns(["group_id", "participant_id", "amount"])
    .execute();
  await db.schema
    .createTable("expense_shares")
    .addColumn("expense_id", "text", (column) => column.notNull())
    .addColumn("group_id", "text", (column) => column.notNull().references("groups.id").onDelete("cascade"))
    .addColumn("participant_id", "text", (column) => column.notNull())
    .addColumn("weight", "bigint", (column) => column.notNull().defaultTo(1))
    .addColumn("amount", "bigint", (column) => column.notNull().check(sql`amount >= 0`))
    .addPrimaryKeyConstraint("expense_shares_pkey", ["group_id", "expense_id", "participant_id"])
    .addForeignKeyConstraint(
      "expense_shares_expense_id_group_id_fkey",
      ["expense_id", "group_id"],
      "expenses",
      ["id", "group_id"],
      (constraint) => constraint.onDelete("cascade"),
    )
    .addForeignKeyConstraint(
      "expense_shares_participant_id_group_id_fkey",
      ["participant_id", "group_id"],
      "participants",
      ["id", "group_id"],
    )
    .execute();
  await db.schema
    .createIndex("expense_shares_participant")
    .on("expense_shares")
    .columns(["group_id", "participant_id", "amount"])
    .execute();
}

/** Every attachment route reads the photos of one expense of one group, hence their index by expense. */
async function createMedia(db: Kysely<unknown>, columns: DialectColumns): Promise<void> {
  await db.schema
    .createTable("media")
    .addColumn("id", "text", (column) => column.notNull().primaryKey())
    .addColumn("group_id", "text", (column) => column.notNull().references("groups.id").onDelete("cascade"))
    .addColumn("expense_id", "text")
    .addColumn("mime", "text", (column) => column.notNull())
    .addColumn("size", "integer", (column) => column.notNull().check(sql`size > 0`))
    .addColumn("sha256", columns.binary, (column) => column.notNull())
    .addColumn("storage_key", "text", (column) => column.notNull())
    .addColumn("thumb_key", "text", (column) => column.notNull())
    .addColumn("created_at", "bigint", (column) => column.notNull())
    .execute();
  await db.schema.createIndex("media_group_expense").on("media").columns(["group_id", "expense_id"]).execute();
}

async function createLog(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable("change_log")
    .addColumn("group_id", "text", (column) => column.notNull().references("groups.id").onDelete("cascade"))
    .addColumn("seq", "bigint", (column) => column.notNull())
    .addColumn("entry_id", "text", (column) => column.notNull())
    .addColumn("entity", "text", (column) => column.notNull())
    .addColumn("entity_id", "text", (column) => column.notNull())
    .addColumn("op", "text", (column) => column.notNull().check(oneOf("op", CHANGE_OPS)))
    .addColumn("actor_user_id", "text")
    .addColumn("summary", "text", (column) => column.notNull().defaultTo("{}"))
    .addColumn("created_at", "bigint", (column) => column.notNull())
    .addPrimaryKeyConstraint("change_log_pkey", ["group_id", "seq"])
    .execute();
  await db.schema
    .createIndex("change_log_entity")
    .on("change_log")
    .columns(["group_id", "entity", "entity_id", "seq"])
    .execute();
  await db.schema.createIndex("change_log_time").on("change_log").columns(["group_id", "created_at", "seq"]).execute();
  await db.schema
    .createTable("applied_mutations")
    .addColumn("group_id", "text", (column) => column.notNull().references("groups.id").onDelete("cascade"))
    .addColumn("mutation_id", "text", (column) => column.notNull())
    .addColumn("result", "text", (column) => column.notNull())
    .addColumn("applied_at", "bigint", (column) => column.notNull())
    .addColumn("request_digest", "text", (column) => column.notNull())
    .addPrimaryKeyConstraint("applied_mutations_pkey", ["group_id", "mutation_id"])
    .execute();
  await db.schema.createIndex("applied_mutations_applied_at").on("applied_mutations").column("applied_at").execute();
}

async function createPaymentMethods(db: Kysely<unknown>, columns: DialectColumns): Promise<void> {
  await db.schema
    .createTable("payment_methods")
    .addColumn("id", "text", (column) => column.notNull().primaryKey())
    .addColumn("user_id", "text", (column) => column.notNull().references("users.id").onDelete("cascade"))
    .addColumn("kind", "text", (column) => column.notNull())
    .addColumn("label", "text", (column) => column.notNull())
    .addColumn("value_encrypted", columns.binary, (column) => column.notNull())
    .addColumn("key_version", "smallint", (column) => column.notNull().defaultTo(1))
    .addColumn("created_at", "bigint", (column) => column.notNull())
    .execute();
  await db.schema
    .createTable("payment_method_reads")
    .addColumn("id", "text", (column) => column.notNull().primaryKey())
    .addColumn("owner_user_id", "text", (column) => column.notNull().references("users.id").onDelete("cascade"))
    .addColumn("reader_user_id", "text", (column) => column.references("users.id").onDelete("set null"))
    .addColumn("group_id", "text", (column) => column.references("groups.id").onDelete("set null"))
    .addColumn("read_at", "bigint", (column) => column.notNull())
    .execute();
  await db.schema.createIndex("payment_methods_user").on("payment_methods").column("user_id").execute();
  await db.schema
    .createIndex("payment_method_reads_owner")
    .on("payment_method_reads")
    .columns(["owner_user_id", "read_at"])
    .execute();
}

async function createPushDeliveries(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable("push_deliveries")
    .addColumn("device_id", "text", (column) => column.notNull().references("devices.id").onDelete("cascade"))
    .addColumn("group_id", "text", (column) => column.notNull().references("groups.id").onDelete("cascade"))
    .addColumn("last_sent_seq", "bigint", (column) => column.notNull())
    .addPrimaryKeyConstraint("push_deliveries_pkey", ["device_id", "group_id"])
    .execute();
}

async function createJobs(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable("jobs")
    .addColumn("id", "text", (column) => column.notNull().primaryKey())
    .addColumn("type", "text", (column) => column.notNull())
    .addColumn("payload", "text", (column) => column.notNull().defaultTo("{}"))
    .addColumn("run_at", "bigint", (column) => column.notNull())
    .addColumn("state", "text", (column) => column.notNull().defaultTo("queued").check(oneOf("state", JOB_STATES)))
    .addColumn("attempts", "integer", (column) => column.notNull().defaultTo(0))
    .addColumn("locked_until", "bigint")
    .addColumn("last_error", "text")
    .addColumn("created_at", "bigint", (column) => column.notNull())
    .execute();
  await db.schema.createIndex("jobs_due").on("jobs").column("run_at").where(sql.ref("state"), "=", "queued").execute();
}

/**
 * Creates the whole schema of spendid, the same on PostgreSQL and SQLite except for the declarations of the engine.
 *
 * Identifiers are text, timestamps of spendid's tables are milliseconds that the application writes, JSON is text,
 * and the tables of a group are keyed by `(id, group_id)` so that a row can only reference rows of its own group.
 * better-auth's tables keep the column types better-auth gives them.
 *
 * @param db - Database to create the schema in, inside the transaction of the migration.
 * @param columns - Column declarations of the engine.
 */
export async function up(db: Kysely<unknown>, columns: DialectColumns): Promise<void> {
  await createAuthTables(db, columns);
  await createDevices(db);
  await createGroups(db);
  await createParticipants(db, columns);
  await createMemberships(db, columns);
  await createCategories(db);
  await createExpenses(db);
  await createExpenseParts(db);
  await createMedia(db, columns);
  await createLog(db);
  await createPaymentMethods(db, columns);
  await createPushDeliveries(db);
  await createJobs(db);
}
