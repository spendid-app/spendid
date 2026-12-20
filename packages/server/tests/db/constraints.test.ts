import {
  CATEGORY_NAME_LENGTH,
  CHANGE_OPS,
  DESCRIPTION_LENGTH,
  DISPLAY_NAME_LENGTH,
  EXPENSE_TITLE_LENGTH,
  GROUP_TITLE_LENGTH,
  MAX_AMOUNT_MINOR,
  PARTICIPANT_NAME_LENGTH,
} from "@spendid/shared";
import type { Bounds } from "@spendid/shared";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { sql } from "kysely";
import type { Insertable, RawBuilder } from "kysely";
import { migrateToLatest } from "../../src/db/migrator";
import type { Database } from "../../src/db/schema";
import { GROUP_TABLES } from "../support/group-tables";
import type { GroupTable } from "../support/group-tables";
import { fixedIdSequence } from "../support/ids";
import { rejectionOf } from "../support/rejection";
import { DATABASE_KINDS, openEmptyDatabase } from "./databases";
import type { TestDatabase } from "./databases";

const NOW = 1_764_000_000_000;

const NOW_ISO = new Date(NOW).toISOString();

/** Tables that belong to better-auth, whose dates are its own. */
const AUTH_TABLES: ReadonlySet<string> = new Set(["users", "session", "account", "verification"]);

type ParticipantFlags = Pick<Insertable<Database["participants"]>, "archived">;

type Member = {
  readonly userId: string;
  readonly participantId: string;
};

type CheckedWrite = readonly [description: string, statement: (row: CheckedRows) => RawBuilder<unknown>];

/** Rows that each check constraint test tries to update. */
type CheckedRows = {
  readonly userId: string;
  readonly groupId: string;
  readonly expenseId: string;
  readonly deviceId: string;
  readonly mediaId: string;
  readonly paymentMethodId: string;
  readonly jobId: string;
};

/** Column that check constraints bound, with the values on each side of its bounds. */
type BoundedColumn = {
  readonly name: string;
  readonly accepted: readonly number[];
  readonly refused: readonly number[];
  /** Writes the integer, or a text of that length. */
  readonly write: (rows: CheckedRows, value: number) => RawBuilder<unknown>;
};

type BoundedValues = Pick<BoundedColumn, "accepted" | "refused">;

type BoundedWrite = readonly [column: string, value: number, write: BoundedColumn["write"]];

type TwoGroups = {
  readonly groupId: string;
  readonly expenseId: string;
  readonly ownParticipantId: string;
  readonly otherParticipantId: string;
};

const nextId = fixedIdSequence();

/** Stands for the normalization of the application, which lowercases a name into its key. */
function nameKey(name: string): string {
  return name.toLowerCase();
}

async function expectConstraintViolation(write: Promise<unknown>): Promise<void> {
  expect(String(await rejectionOf(write))).toMatch(/constraint/i);
}

/** Largest integer of the column of the size of a photo, whose limit each instance sets. */
const LARGEST_MEDIA_SIZE = 2_147_483_647;

function within(bounds: Bounds): BoundedValues {
  return { accepted: [bounds.min, bounds.max], refused: [bounds.min - 1, bounds.max + 1] };
}

function atMost(max: number): BoundedValues {
  return { accepted: [max], refused: [max + 1] };
}

function textOfLength(length: number): string {
  return "x".repeat(length);
}

/** The migrations write their limits as literals: these hold them to the constants that the application checks. */
const BOUNDED_COLUMNS: readonly BoundedColumn[] = [
  {
    name: "users.display_name length",
    ...within(DISPLAY_NAME_LENGTH),
    write: (rows, length) => sql`update users set display_name = ${textOfLength(length)} where id = ${rows.userId}`,
  },
  {
    name: "groups.title length",
    ...within(GROUP_TITLE_LENGTH),
    write: (rows, length) => sql`update groups set title = ${textOfLength(length)} where id = ${rows.groupId}`,
  },
  {
    name: "groups.description length",
    ...atMost(DESCRIPTION_LENGTH.max),
    write: (rows, length) => sql`update groups set description = ${textOfLength(length)} where id = ${rows.groupId}`,
  },
  {
    name: "participants.name length",
    ...within(PARTICIPANT_NAME_LENGTH),
    write: (rows, length) =>
      sql`update participants set name = ${textOfLength(length)} where group_id = ${rows.groupId}`,
  },
  {
    name: "categories.name length",
    ...within(CATEGORY_NAME_LENGTH),
    write: (rows, length) => sql`update categories set name = ${textOfLength(length)} where group_id = ${rows.groupId}`,
  },
  {
    name: "expenses.title length",
    ...within(EXPENSE_TITLE_LENGTH),
    write: (rows, length) => sql`update expenses set title = ${textOfLength(length)} where id = ${rows.expenseId}`,
  },
  {
    name: "expenses.description length",
    ...atMost(DESCRIPTION_LENGTH.max),
    write: (rows, length) =>
      sql`update expenses set description = ${textOfLength(length)} where id = ${rows.expenseId}`,
  },
  {
    name: "expenses.amount",
    ...within({ min: 1, max: MAX_AMOUNT_MINOR }),
    write: (rows, amount) => sql`update expenses set amount = ${amount} where id = ${rows.expenseId}`,
  },
  {
    name: "expense_payers.amount",
    accepted: [1],
    refused: [0],
    write: (rows, amount) => sql`update expense_payers set amount = ${amount} where group_id = ${rows.groupId}`,
  },
  {
    name: "expense_shares.amount",
    accepted: [0],
    refused: [-1],
    write: (rows, amount) => sql`update expense_shares set amount = ${amount} where group_id = ${rows.groupId}`,
  },
  {
    name: "media.size",
    accepted: [LARGEST_MEDIA_SIZE],
    refused: [],
    write: (rows, size) => sql`update media set size = ${size} where id = ${rows.mediaId}`,
  },
];

function boundedWrites(side: keyof BoundedValues): readonly BoundedWrite[] {
  return BOUNDED_COLUMNS.flatMap((column) =>
    column[side].map((value): BoundedWrite => [column.name, value, column.write]),
  );
}

/** Writes that a check constraint refuses, each on a row that was valid until then. */
const INVALID_WRITES: readonly CheckedWrite[] = [
  ["a currency of four letters", (rows) => sql`update groups set currency = 'EURO' where id = ${rows.groupId}`],
  ["an unknown change op", (rows) => sql`update change_log set op = 'move' where group_id = ${rows.groupId}`],
  ["an unknown job state", (rows) => sql`update jobs set state = 'lost' where id = ${rows.jobId}`],
];

/** Writes of a value that a later version may add to a list: the server checks these lists, not the database. */
const LATER_VALUES: readonly CheckedWrite[] = [
  ["a new member role", (rows) => sql`update memberships set role = 'admin' where group_id = ${rows.groupId}`],
  ["a new expense type", (rows) => sql`update expenses set type = 'gift' where id = ${rows.expenseId}`],
  ["a new split method", (rows) => sql`update expenses set split_method = 'random' where id = ${rows.expenseId}`],
  ["a new platform", (rows) => sql`update devices set platform = 'windows' where id = ${rows.deviceId}`],
  ["a new push provider", (rows) => sql`update devices set push_provider = 'apns' where id = ${rows.deviceId}`],
  ["a new image type", (rows) => sql`update media set mime = 'image/avif' where id = ${rows.mediaId}`],
  ["a new change entity", (rows) => sql`update change_log set entity = 'comment' where group_id = ${rows.groupId}`],
  [
    "a new payment method kind",
    (rows) => sql`update payment_methods set kind = 'crypto' where id = ${rows.paymentMethodId}`,
  ],
];

describe.each(DATABASE_KINDS)("constraints of the schema on %s", (kind) => {
  let database: TestDatabase;

  async function insertUser(): Promise<string> {
    const id = nextId();

    await database.db
      .insertInto("users")
      .values({
        id,
        display_name: "Alice",
        email: `${id}@example.org`,
        email_verified: false,
        created_at: NOW_ISO,
        updated_at: NOW_ISO,
      })
      .execute();

    return id;
  }

  async function insertGroup(): Promise<string> {
    const id = nextId();

    await database.db
      .insertInto("groups")
      .values({ id, title: "Trip", currency: "EUR", join_token: id, created_at: NOW })
      .execute();

    return id;
  }

  function insertParticipant(
    groupId: string,
    name: string,
    flags: ParticipantFlags = {},
    id: string = nextId(),
  ): Promise<unknown> {
    return database.db
      .insertInto("participants")
      .values({ id, group_id: groupId, name, name_key: nameKey(name), ...flags })
      .execute();
  }

  async function addParticipant(groupId: string, name: string, flags: ParticipantFlags = {}): Promise<string> {
    const id = nextId();

    await insertParticipant(groupId, name, flags, id);

    return id;
  }

  function insertMembership(groupId: string, participantId: string, userId: string): Promise<unknown> {
    return database.db
      .insertInto("memberships")
      .values({ group_id: groupId, participant_id: participantId, user_id: userId, joined_at: NOW })
      .execute();
  }

  async function addMember(groupId: string, name: string): Promise<Member> {
    const userId = await insertUser();
    const participantId = await addParticipant(groupId, name);

    await insertMembership(groupId, participantId, userId);

    return { userId, participantId };
  }

  async function addCategory(groupId: string, name: string): Promise<string> {
    const id = nextId();

    await database.db
      .insertInto("categories")
      .values({ id, group_id: groupId, name, name_key: nameKey(name), icon: "🍕" })
      .execute();

    return id;
  }

  async function addExpense(groupId: string, categoryId: string | null = null): Promise<string> {
    const id = nextId();

    await database.db
      .insertInto("expenses")
      .values({
        id,
        group_id: groupId,
        type: "expense",
        title: "Dinner",
        amount: 3000,
        spent_at: "2026-11-26",
        category_id: categoryId,
        split_method: "even",
        created_at: NOW,
        updated_at: NOW,
      })
      .execute();

    return id;
  }

  function insertPayer(groupId: string, expenseId: string, participantId: string): Promise<unknown> {
    return database.db
      .insertInto("expense_payers")
      .values({ expense_id: expenseId, group_id: groupId, participant_id: participantId, amount: 3000 })
      .execute();
  }

  function insertShare(groupId: string, expenseId: string, participantId: string): Promise<unknown> {
    return database.db
      .insertInto("expense_shares")
      .values({ expense_id: expenseId, group_id: groupId, participant_id: participantId, amount: 3000 })
      .execute();
  }

  async function addMedia(groupId: string, expenseId: string): Promise<string> {
    const id = nextId();

    await database.db
      .insertInto("media")
      .values({
        id,
        group_id: groupId,
        expense_id: expenseId,
        mime: "image/jpeg",
        size: 1,
        sha256: new Uint8Array(32),
        storage_key: id,
        thumb_key: id,
        created_at: NOW,
      })
      .execute();

    return id;
  }

  /** A device of a user, with the session it needs. */
  async function addDevice(userId: string): Promise<string> {
    const sessionId = nextId();
    const id = nextId();

    await database.db
      .insertInto("session")
      .values({
        id: sessionId,
        user_id: userId,
        token: sessionId,
        expires_at: NOW_ISO,
        created_at: NOW_ISO,
        updated_at: NOW_ISO,
      })
      .execute();
    await database.db
      .insertInto("devices")
      .values({
        id,
        user_id: userId,
        session_id: sessionId,
        label: "Phone",
        platform: "web",
        push_provider: "webpush",
        created_at: NOW,
      })
      .execute();

    return id;
  }

  function addPushDelivery(groupId: string, deviceId: string): Promise<unknown> {
    return database.db
      .insertInto("push_deliveries")
      .values({ device_id: deviceId, group_id: groupId, last_sent_seq: 0 })
      .execute();
  }

  /** A group with an expense and a participant, and a participant of another group. */
  async function twoGroups(): Promise<TwoGroups> {
    const groupId = await insertGroup();
    const otherGroupId = await insertGroup();

    return {
      groupId,
      expenseId: await addExpense(groupId),
      ownParticipantId: await addParticipant(groupId, "Alice"),
      otherParticipantId: await addParticipant(otherGroupId, "Bob"),
    };
  }

  async function countInGroup(table: GroupTable, groupId: string): Promise<number> {
    const rows = await database.db.selectFrom(table).select("group_id").where("group_id", "=", groupId).execute();

    return rows.length;
  }

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
  });

  afterAll(async () => {
    await database.destroy();
  });

  describe("composite keys", () => {
    test("refuse a payer whose participant belongs to another group", async () => {
      const { groupId, expenseId, ownParticipantId, otherParticipantId } = await twoGroups();

      await insertPayer(groupId, expenseId, ownParticipantId);
      await expectConstraintViolation(insertPayer(groupId, expenseId, otherParticipantId));
    });

    test("refuse a share whose participant belongs to another group", async () => {
      const { groupId, expenseId, ownParticipantId, otherParticipantId } = await twoGroups();

      await insertShare(groupId, expenseId, ownParticipantId);
      await expectConstraintViolation(insertShare(groupId, expenseId, otherParticipantId));
    });

    test("refuse a membership whose participant belongs to another group", async () => {
      const { groupId, ownParticipantId, otherParticipantId } = await twoGroups();

      await insertMembership(groupId, ownParticipantId, await insertUser());
      await expectConstraintViolation(insertMembership(groupId, otherParticipantId, await insertUser()));
    });

    test("refuse an expense whose category belongs to another group", async () => {
      const groupId = await insertGroup();
      const otherCategoryId = await addCategory(await insertGroup(), "Food");

      await addExpense(groupId, await addCategory(groupId, "Food"));
      await expectConstraintViolation(addExpense(groupId, otherCategoryId));
    });
  });

  describe("participant names", () => {
    test("are unique within a group, whatever their case", async () => {
      const groupId = await insertGroup();

      await insertParticipant(groupId, "Alice");
      await expectConstraintViolation(insertParticipant(groupId, "ALICE"));
    });

    test("may repeat in another group", async () => {
      await insertParticipant(await insertGroup(), "Alice");
      await insertParticipant(await insertGroup(), "Alice");
    });

    test("are freed by archiving, and an archived participant cannot take back a name in use", async () => {
      const groupId = await insertGroup();
      const archivedId = await addParticipant(groupId, "Bob");
      const reactivate = (): Promise<unknown> =>
        database.db
          .updateTable("participants")
          .set({ archived: false })
          .where("group_id", "=", groupId)
          .where("id", "=", archivedId)
          .execute();

      await database.db
        .updateTable("participants")
        .set({ archived: true })
        .where("group_id", "=", groupId)
        .where("id", "=", archivedId)
        .execute();
      await insertParticipant(groupId, "bob");
      await insertParticipant(groupId, "BOB", { archived: true });
      await expectConstraintViolation(reactivate());
    });
  });

  test("category names are unique within a group, whatever their case", async () => {
    const groupId = await insertGroup();

    await addCategory(groupId, "Food");
    await expectConstraintViolation(addCategory(groupId, "food"));
  });

  describe("deletion", () => {
    test("of a group deletes all its rows", async () => {
      const groupId = await insertGroup();
      const member = await addMember(groupId, "Alice");
      const expenseId = await addExpense(groupId, await addCategory(groupId, "Food"));

      await insertPayer(groupId, expenseId, member.participantId);
      await insertShare(groupId, expenseId, member.participantId);
      await addMedia(groupId, expenseId);
      await addPushDelivery(groupId, await addDevice(member.userId));
      await database.db
        .insertInto("change_log")
        .values({
          group_id: groupId,
          seq: 1,
          entry_id: nextId(),
          entity: "expense",
          entity_id: expenseId,
          op: "upsert",
          created_at: NOW,
        })
        .execute();
      await database.db
        .insertInto("applied_mutations")
        .values({ group_id: groupId, mutation_id: nextId(), result: "{}", request_digest: "digest", applied_at: NOW })
        .execute();

      expect(await Promise.all(GROUP_TABLES.map((table) => countInGroup(table, groupId)))).toEqual(
        GROUP_TABLES.map(() => 1),
      );

      await database.db.deleteFrom("groups").where("id", "=", groupId).execute();

      expect(await Promise.all(GROUP_TABLES.map((table) => countInGroup(table, groupId)))).toEqual(
        GROUP_TABLES.map(() => 0),
      );
    });

    test("of a participant alone is refused while a membership links it to an account", async () => {
      const groupId = await insertGroup();
      const member = await addMember(groupId, "Alice");
      const unlinkedId = await addParticipant(groupId, "Bob");

      await database.db.deleteFrom("participants").where("id", "=", unlinkedId).execute();
      await expectConstraintViolation(
        database.db.deleteFrom("participants").where("id", "=", member.participantId).execute(),
      );
    });

    test("of a category is refused while an expense uses it", async () => {
      const groupId = await insertGroup();
      const categoryId = await addCategory(groupId, "Food");

      await addExpense(groupId, categoryId);
      await expectConstraintViolation(database.db.deleteFrom("categories").where("id", "=", categoryId).execute());
    });

    test("of a session deletes its device", async () => {
      const userId = await insertUser();
      const sessionId = nextId();

      await database.db
        .insertInto("session")
        .values({
          id: sessionId,
          user_id: userId,
          token: sessionId,
          expires_at: NOW_ISO,
          created_at: NOW_ISO,
          updated_at: NOW_ISO,
        })
        .execute();
      await database.db
        .insertInto("devices")
        .values({
          id: nextId(),
          user_id: userId,
          session_id: sessionId,
          label: "Phone",
          platform: "android",
          created_at: NOW,
        })
        .execute();
      await database.db.deleteFrom("session").where("id", "=", sessionId).execute();

      expect(await database.db.selectFrom("devices").select("id").where("user_id", "=", userId).execute()).toEqual([]);
    });
  });

  describe("check constraints", () => {
    let rows: CheckedRows;

    beforeAll(async () => {
      const groupId = await insertGroup();
      const member = await addMember(groupId, "Alice");
      const expenseId = await addExpense(groupId, await addCategory(groupId, "Food"));
      const paymentMethodId = nextId();
      const jobId = nextId();

      await insertPayer(groupId, expenseId, member.participantId);
      await insertShare(groupId, expenseId, member.participantId);
      const deviceId = await addDevice(member.userId);
      const mediaId = await addMedia(groupId, expenseId);
      await database.db
        .insertInto("change_log")
        .values({
          group_id: groupId,
          seq: 1,
          entry_id: nextId(),
          entity: "expense",
          entity_id: expenseId,
          op: "upsert",
          created_at: NOW,
        })
        .execute();
      await database.db
        .insertInto("payment_methods")
        .values({
          id: paymentMethodId,
          user_id: member.userId,
          kind: "iban",
          label: "Bank",
          value_encrypted: new Uint8Array(1),
          created_at: NOW,
        })
        .execute();
      await database.db.insertInto("jobs").values({ id: jobId, type: "purge", run_at: NOW, created_at: NOW }).execute();
      rows = { userId: member.userId, groupId, expenseId, deviceId, mediaId, paymentMethodId, jobId };
    });

    test.each(boundedWrites("accepted"))("accept %s %d", async (_column, value, write) => {
      const result = await write(rows, value).execute(database.db);

      expect(result.numAffectedRows).toBe(1n);
    });

    test.each(boundedWrites("refused"))("refuse %s %d", async (_column, value, write) => {
      await expectConstraintViolation(write(rows, value).execute(database.db));
    });

    test.each(CHANGE_OPS)("accept the change op %s", async (op) => {
      const result = await sql`update change_log set op = ${op} where group_id = ${rows.groupId}`.execute(database.db);

      expect(result.numAffectedRows).toBe(1n);
    });

    test.each(INVALID_WRITES)("refuse %s", async (_description, statement) => {
      await expectConstraintViolation(statement(rows).execute(database.db));
    });

    test.each(LATER_VALUES)("accept %s", async (_description, statement) => {
      const result = await statement(rows).execute(database.db);

      expect(result.numAffectedRows).toBe(1n);
    });
  });

  test("refuses a stored mutation result without the digest of its mutation", async () => {
    const groupId = await insertGroup();
    const insertion = sql`
      insert into applied_mutations (group_id, mutation_id, result, applied_at)
      values (${groupId}, ${nextId()}, '{}', ${NOW})
    `.execute(database.db);

    expect(String(await rejectionOf(insertion))).toContain("request_digest");
  });

  test("no timestamp of spendid's tables has a default: the application writes them", async () => {
    const tables = await database.db.introspection.getTables();
    const timestamps = tables
      .filter((table) => !AUTH_TABLES.has(table.name))
      .flatMap((table) => table.columns.filter((column) => column.name.endsWith("_at")));

    expect(timestamps.length).toBeGreaterThan(0);
    expect(timestamps.filter((column) => column.hasDefaultValue)).toEqual([]);
  });
});
