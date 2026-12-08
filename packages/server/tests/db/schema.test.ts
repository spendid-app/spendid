import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { sql } from "kysely";
import { rejectionOf } from "../rejection";
import { openEmptyDatabase } from "./databases";
import type { TestDatabase } from "./databases";

const SCHEMA_PATH = join(import.meta.dir, "..", "..", "..", "..", "docs", "dev", "plan", "schema.sql");

type ParticipantRow = {
  readonly name: string;
  readonly archived: boolean;
};

type CountRow = {
  readonly count: number;
};

type UserDefaults = {
  readonly locale: string;
  readonly email_verified: boolean;
  readonly updated_at: Date;
};

type Member = {
  readonly userId: string;
  readonly participantId: string;
};

let database: TestDatabase;

function newId(): string {
  return Bun.randomUUIDv7();
}

async function insertUser(name: string): Promise<string> {
  const id = newId();

  await sql`INSERT INTO users (id, email, display_name) VALUES (${id}, ${`${name}@example.org`}, ${name})`.execute(
    database.db,
  );

  return id;
}

async function insertGroup(): Promise<string> {
  const id = newId();

  await sql`INSERT INTO groups (id, title, currency, join_token) VALUES (${id}, 'Trip', 'EUR', ${newId()})`.execute(
    database.db,
  );

  return id;
}

async function insertMember(groupId: string, name: string): Promise<Member> {
  const userId = await insertUser(name);
  const participantId = newId();

  await sql`INSERT INTO participants (id, group_id, name) VALUES (${participantId}, ${groupId}, ${name})`.execute(
    database.db,
  );
  await sql`INSERT INTO memberships (group_id, participant_id, user_id) VALUES (${groupId}, ${participantId}, ${userId})`.execute(
    database.db,
  );

  return {
    userId,
    participantId,
  };
}

type GroupTable = "memberships" | "participants" | "expenses" | "expense_payers" | "expense_shares";

async function countInGroup(table: GroupTable, groupId: string): Promise<number> {
  const { rows } = await sql<CountRow>`SELECT count(*)::int AS count FROM ${sql.table(table)}
    WHERE group_id = ${groupId}`.execute(database.db);

  return rows[0]?.count ?? 0;
}

async function countDevices(userId: string): Promise<number> {
  const { rows } = await sql<CountRow>`SELECT count(*)::int AS count FROM devices
    WHERE user_id = ${userId}`.execute(database.db);

  return rows[0]?.count ?? 0;
}

describe("schema.sql on PostgreSQL", () => {
  beforeAll(async () => {
    database = await openEmptyDatabase("postgres");
    await sql.raw(readFileSync(SCHEMA_PATH, "utf8")).execute(database.db);
  });

  afterAll(async () => {
    await database.destroy();
  });

  beforeEach(async () => {
    await sql`TRUNCATE users, groups CASCADE`.execute(database.db);
  });

  test("deleting a group deletes its memberships and participants", async () => {
    const groupId = await insertGroup();

    await insertMember(groupId, "alice");
    await insertMember(groupId, "bob");
    await sql`DELETE FROM groups WHERE id = ${groupId}`.execute(database.db);

    expect(await countInGroup("memberships", groupId)).toBe(0);
    expect(await countInGroup("participants", groupId)).toBe(0);
  });

  test("deleting a group deletes its expenses with their payers and shares", async () => {
    const groupId = await insertGroup();
    const alice = await insertMember(groupId, "alice");
    const expenseId = newId();

    await sql`INSERT INTO expenses (id, group_id, type, title, amount, spent_at, split_method)
      VALUES (${expenseId}, ${groupId}, 'expense', 'Dinner', 3000, '2026-11-26', 'even')`.execute(database.db);
    await sql`INSERT INTO expense_payers (expense_id, group_id, participant_id, amount)
      VALUES (${expenseId}, ${groupId}, ${alice.participantId}, 3000)`.execute(database.db);
    await sql`INSERT INTO expense_shares (expense_id, group_id, participant_id, amount)
      VALUES (${expenseId}, ${groupId}, ${alice.participantId}, 3000)`.execute(database.db);
    await sql`DELETE FROM groups WHERE id = ${groupId}`.execute(database.db);

    expect(await countInGroup("expenses", groupId)).toBe(0);
    expect(await countInGroup("expense_payers", groupId)).toBe(0);
    expect(await countInGroup("expense_shares", groupId)).toBe(0);
    expect(await countInGroup("participants", groupId)).toBe(0);
  });

  test("a membership cannot point to a group that does not exist", async () => {
    const groupId = await insertGroup();
    const member = await insertMember(groupId, "alice");
    const orphan = sql`INSERT INTO memberships (group_id, participant_id, user_id)
      VALUES (${newId()}, ${member.participantId}, ${member.userId})`.execute(database.db);

    expect(await rejectionOf(orphan)).toBeInstanceOf(Error);
  });

  test("deleting an account removes its membership and keeps its participant as it was", async () => {
    const groupId = await insertGroup();
    const alice = await insertMember(groupId, "alice");

    await sql`DELETE FROM users WHERE id = ${alice.userId}`.execute(database.db);

    const { rows } = await sql<ParticipantRow>`SELECT name, archived FROM participants
      WHERE id = ${alice.participantId} AND group_id = ${groupId}`.execute(database.db);

    expect(rows).toEqual([
      {
        name: "alice",
        archived: false,
      },
    ]);
    expect(await countInGroup("memberships", groupId)).toBe(0);
  });

  test("revoking a session removes the device that belongs to it", async () => {
    const userId = await insertUser("alice");
    const sessionId = newId();

    await sql`INSERT INTO session (id, user_id, token, expires_at)
      VALUES (${sessionId}, ${userId}, ${newId()}, now() + interval '1 day')`.execute(database.db);
    await sql`INSERT INTO devices (id, user_id, session_id, label, platform)
      VALUES (${newId()}, ${userId}, ${sessionId}, 'Phone', 'android')`.execute(database.db);
    await sql`DELETE FROM session WHERE id = ${sessionId}`.execute(database.db);

    expect(await countDevices(userId)).toBe(0);
  });

  test("a new user gets the better-auth defaults and the English locale", async () => {
    const id = await insertUser("alice");
    const { rows } = await sql<UserDefaults>`SELECT locale, email_verified, updated_at FROM users
      WHERE id = ${id}`.execute(database.db);

    expect(rows).toEqual([
      {
        locale: "en-US",
        email_verified: false,
        updated_at: expect.any(Date),
      },
    ]);
  });
});
