import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { z } from "@hono/zod-openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";
import type { MemberRole } from "@spendid/shared";
import { migrateToLatest } from "../src/db/migrator";
import { errorBodySchema } from "../src/models/error";
import { groupPageSchema } from "../src/models/groups";
import type { Group } from "../src/models/groups";
import { API_PREFIX, OPENAPI_DOC_PATH } from "../src/utils/openapi";
import { bearer, createAccountsApp, requestAs, signUpAccount } from "./accounts";
import type { TestAccount } from "./accounts";
import { DATABASE_KINDS, openEmptyDatabase } from "./db/databases";
import type { TestDatabase } from "./db/databases";
import { createGroupAs, groupPath, readLog } from "./group-api";

/** Signing up and signing in the accounts of the file hashes passwords on each database. */
const SETUP_TIMEOUT_MS = 60_000;

const NOW = 1_764_000_000_000;

const documentSchema = z.object({ paths: z.record(z.string(), z.record(z.string(), z.unknown())) });

let nextIdSuffix = 1;

function nextId(): string {
  const suffix = String(nextIdSuffix).padStart(12, "0");

  nextIdSuffix += 1;

  return `0190a5c0-0000-7000-8000-${suffix}`;
}

async function errorCode(response: Response): Promise<string> {
  return errorBodySchema.parse(await response.json()).code;
}

/** Group of the owner that other accounts joined, each with a participant of its own. */
type SharedGroup = {
  readonly group: Group;
  /** Participant of each member, by account. */
  readonly participants: ReadonlyMap<string, string>;
};

describe.each(DATABASE_KINDS)("members of a group on %s", (kind) => {
  let database: TestDatabase;
  let app: OpenAPIHono;
  let owner: TestAccount;
  let bruno: TestAccount;
  let carol: TestAccount;

  async function joinToken(groupId: string): Promise<string> {
    const row = await database.db
      .selectFrom("groups")
      .select("join_token")
      .where("id", "=", groupId)
      .executeTakeFirstOrThrow();

    return row.join_token;
  }

  /** Creates a group of the owner, which each account joins with a new participant. */
  async function sharedGroup(members: readonly TestAccount[]): Promise<SharedGroup> {
    const group = await createGroupAs(app, owner.token, {
      id: nextId(),
      title: "Flat",
      currencyCode: "EUR",
    });
    const token = await joinToken(group.id);
    const joined = await Promise.all(
      members.map(async (member, index) => {
        const response = await requestAs(app, "POST", `${API_PREFIX}/invitations/${token}/join`, member.token, {
          newParticipantName: `Member ${index + 1}`,
        });
        const { participantId } = z.object({ participantId: z.uuid() }).parse(await response.json());

        return [member.userId, participantId] as const;
      }),
    );

    return {
      group,
      participants: new Map([[owner.userId, group.participantId], ...joined]),
    };
  }

  async function roles(groupId: string): Promise<Record<string, MemberRole>> {
    const rows = await database.db
      .selectFrom("memberships")
      .select(["user_id", "role"])
      .where("group_id", "=", groupId)
      .execute();

    return Object.fromEntries(rows.map((row) => [row.user_id, row.role]));
  }

  async function participantState(groupId: string, participantId: string): Promise<[boolean, boolean]> {
    const participant = await database.db
      .selectFrom("participants")
      .select("archived")
      .where("group_id", "=", groupId)
      .where("id", "=", participantId)
      .executeTakeFirstOrThrow();
    const link = await database.db
      .selectFrom("memberships")
      .select("user_id")
      .where("group_id", "=", groupId)
      .where("participant_id", "=", participantId)
      .executeTakeFirst();

    return [participant.archived, link !== undefined];
  }

  async function readGroup(groupId: string, account: TestAccount): Promise<Response> {
    return await app.request(groupPath(groupId), { headers: bearer(account.token) });
  }

  async function leave(groupId: string, account: TestAccount): Promise<Response> {
    return await requestAs(app, "POST", groupPath(groupId, "/leave"), account.token);
  }

  async function transfer(groupId: string, account: TestAccount, body: unknown): Promise<Response> {
    return await requestAs(app, "POST", groupPath(groupId, "/transfer-ownership"), account.token, body);
  }

  async function remove(groupId: string, account: TestAccount, userId: string): Promise<Response> {
    return await requestAs(app, "DELETE", groupPath(groupId, `/members/${userId}`), account.token);
  }

  async function deleteGroup(groupId: string, account: TestAccount): Promise<Response> {
    return await requestAs(app, "DELETE", groupPath(groupId), account.token);
  }

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
    app = createAccountsApp(database, {
      rateLimits: {},
      now: () => NOW,
    });
    owner = await signUpAccount(app, database, "Owner");
    bruno = await signUpAccount(app, database, "Bruno");
    carol = await signUpAccount(app, database, "Carol");
  }, SETUP_TIMEOUT_MS);

  afterAll(async () => {
    await database.destroy();
  });

  describe("POST /v1/groups/{groupId}/leave", () => {
    test("unlinks the participant of a member, who keeps it in the group, with a membership log row", async () => {
      const { group, participants } = await sharedGroup([bruno]);
      const participantId = participants.get(bruno.userId) ?? "";
      const before = (await readLog(database.db, group.id)).length;
      const response = await leave(group.id, bruno);
      const log = (await readLog(database.db, group.id)).slice(before);

      expect(response.status).toBe(204);
      expect(await roles(group.id)).toEqual({ [owner.userId]: "owner" });
      expect(await participantState(group.id, participantId)).toEqual([false, false]);
      expect(log).toMatchObject([
        {
          entity: "membership",
          entity_id: bruno.userId,
          op: "delete",
          actor_user_id: bruno.userId,
          summary: JSON.stringify({ participantId }),
          created_at: NOW,
        },
      ]);
      expect((await readGroup(group.id, bruno)).status).toBe(404);
    });

    test("refuses the owner while other members remain with 409 ownership_transfer_required", async () => {
      const { group } = await sharedGroup([bruno]);
      const response = await leave(group.id, owner);

      expect(response.status).toBe(409);
      expect(await errorCode(response)).toBe("ownership_transfer_required");
      expect(await roles(group.id)).toEqual({
        [owner.userId]: "owner",
        [bruno.userId]: "member",
      });
    });

    test("lets the owner leave as the last member: the group stays, without members", async () => {
      const { group } = await sharedGroup([]);
      const response = await leave(group.id, owner);
      const { deleted_at: deletedAt } = await database.db
        .selectFrom("groups")
        .select("deleted_at")
        .where("id", "=", group.id)
        .executeTakeFirstOrThrow();

      expect(response.status).toBe(204);
      expect(await roles(group.id)).toEqual({});
      expect(deletedAt).toBeNull();
    });
  });

  describe("POST /v1/groups/{groupId}/transfer-ownership", () => {
    test("passes ownership to another member, with a membership log row for each, and the former owner may leave", async () => {
      const { group, participants } = await sharedGroup([bruno]);
      const before = (await readLog(database.db, group.id)).length;
      const response = await transfer(group.id, owner, { userId: bruno.userId });
      const log = (await readLog(database.db, group.id)).slice(before);

      expect(response.status).toBe(204);
      expect(await roles(group.id)).toEqual({
        [owner.userId]: "member",
        [bruno.userId]: "owner",
      });
      expect(log.map((row) => [row.entity, row.entity_id, row.op, row.summary])).toEqual([
        [
          "membership",
          owner.userId,
          "upsert",
          JSON.stringify({
            participantId: participants.get(owner.userId),
            role: "member",
          }),
        ],
        [
          "membership",
          bruno.userId,
          "upsert",
          JSON.stringify({
            participantId: participants.get(bruno.userId),
            role: "owner",
          }),
        ],
      ]);
      expect((await leave(group.id, owner)).status).toBe(204);
      expect((await transfer(group.id, owner, { userId: bruno.userId })).status).toBe(404);
    });

    test("refuses an account that is not a member with 404 not_found, and the owner itself with 400", async () => {
      const { group } = await sharedGroup([bruno]);
      const outsider = await transfer(group.id, owner, { userId: carol.userId });
      const itself = await transfer(group.id, owner, { userId: owner.userId });
      const invalid = await transfer(group.id, owner, { userId: "bruno" });

      expect([outsider.status, itself.status, invalid.status]).toEqual([404, 400, 400]);
      expect([await errorCode(outsider), await errorCode(itself), await errorCode(invalid)]).toEqual([
        "not_found",
        "invalid_request",
        "invalid_request",
      ]);
      expect((await roles(group.id))[owner.userId]).toBe("owner");
    });
  });

  describe("DELETE /v1/groups/{groupId}/members/{userId}", () => {
    test("removes an account, whose participant stays unlinked and who gets 404 on the group", async () => {
      const { group, participants } = await sharedGroup([bruno, carol]);
      const participantId = participants.get(bruno.userId) ?? "";
      const before = (await readLog(database.db, group.id)).length;
      const response = await remove(group.id, owner, bruno.userId);
      const log = (await readLog(database.db, group.id)).slice(before);
      const afterwards = await readGroup(group.id, bruno);

      expect(response.status).toBe(204);
      expect(await roles(group.id)).toEqual({
        [owner.userId]: "owner",
        [carol.userId]: "member",
      });
      expect(await participantState(group.id, participantId)).toEqual([false, false]);
      expect(log).toMatchObject([
        {
          entity: "membership",
          entity_id: bruno.userId,
          op: "delete",
          actor_user_id: owner.userId,
          summary: JSON.stringify({ participantId }),
        },
      ]);
      expect(afterwards.status).toBe(404);
      expect(await errorCode(afterwards)).toBe("not_found");
    });

    test("refuses an account that is not a member with 404 not_found, and the owner itself with 400", async () => {
      const { group } = await sharedGroup([bruno]);
      const outsider = await remove(group.id, owner, carol.userId);
      const itself = await remove(group.id, owner, owner.userId);

      expect([outsider.status, itself.status]).toEqual([404, 400]);
      expect([await errorCode(outsider), await errorCode(itself)]).toEqual(["not_found", "invalid_request"]);
    });
  });

  describe("DELETE /v1/groups/{groupId}", () => {
    test("deletes the group logically, with a group log row, and keeps its memberships", async () => {
      const { group } = await sharedGroup([bruno]);
      const before = (await readLog(database.db, group.id)).length;
      const response = await deleteGroup(group.id, owner);
      const log = (await readLog(database.db, group.id)).slice(before);
      const { deleted_at: deletedAt } = await database.db
        .selectFrom("groups")
        .select("deleted_at")
        .where("id", "=", group.id)
        .executeTakeFirstOrThrow();

      expect(response.status).toBe(204);
      expect(deletedAt).toBe(NOW);
      expect(await roles(group.id)).toEqual({
        [owner.userId]: "owner",
        [bruno.userId]: "member",
      });
      expect(log).toMatchObject([
        {
          entity: "group",
          entity_id: group.id,
          op: "delete",
          actor_user_id: owner.userId,
        },
      ]);
    });

    test("answers 410 group_deleted to its former members, and 404 to a member removed before", async () => {
      const { group } = await sharedGroup([bruno, carol]);

      await remove(group.id, owner, carol.userId);
      await deleteGroup(group.id, owner);

      const outcomes = await Promise.all(
        [owner, bruno, carol].map(async (account) => {
          const response = await readGroup(group.id, account);

          return `${response.status} ${await errorCode(response)}`;
        }),
      );

      expect(outcomes).toEqual(["410 group_deleted", "410 group_deleted", "404 not_found"]);
    });

    test("leaves the group out of the list of its former members and closes its invitation link", async () => {
      const { group } = await sharedGroup([bruno]);
      const token = await joinToken(group.id);

      await deleteGroup(group.id, owner);

      const list = await app.request(`${API_PREFIX}/groups`, { headers: bearer(bruno.token) });
      const preview = await app.request(`${API_PREFIX}/invitations/${token}`, { headers: bearer(carol.token) });

      expect(groupPageSchema.parse(await list.json()).items.map((item) => item.id)).not.toContain(group.id);
      expect(preview.status).toBe(404);
    });
  });

  test("GET /v1/doc lists leave, transfer-ownership, the removal and the deletion", async () => {
    const response = await app.request(`${API_PREFIX}${OPENAPI_DOC_PATH}`);
    const { paths } = documentSchema.parse(await response.json());

    expect(Object.keys(paths["/groups/{groupId}/leave"] ?? {})).toEqual(["post"]);
    expect(Object.keys(paths["/groups/{groupId}/transfer-ownership"] ?? {})).toEqual(["post"]);
    expect(Object.keys(paths["/groups/{groupId}/members/{userId}"] ?? {})).toEqual(["delete"]);
    expect(Object.keys(paths["/groups/{groupId}"] ?? {}).toSorted()).toEqual(["delete", "get"]);
  });
});
