import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { migrateToLatest } from "../../src/db/migrator";
import type { ActivityEntry } from "../../src/models/activity";
import { groupPageSchema, groupSchema } from "../../src/models/groups";
import type { LinkedGroup } from "../support/group-api";
import { memberProfileListSchema } from "../../src/models/members";
import type { MemberProfile } from "../../src/models/members";
import { avatarUrlOf } from "../../src/models/users";
import { API_PREFIX } from "../../src/utils/openapi";
import { bearer, createAccountsApp, requestAs, signUpAccount } from "../support/accounts";
import type { TestAccount } from "../support/accounts";
import { DATABASE_KINDS, openEmptyDatabase } from "../db/databases";
import type { TestDatabase } from "../db/databases";
import { errorCode } from "../support/error-body";
import { groupPath, groupWithMembers, joinTokenOf, readLog, roles } from "../support/group-api";
import { fixedIdSequence } from "../support/ids";
import { joinPath } from "../support/invitation-api";
import { captureLogs, stopCapturingLogs } from "../support/logs";
import { mutationOf } from "../support/mutation-batches";
import { postMutations } from "../support/sync-api";
import { LONG_SETUP_TIMEOUT_MS } from "../support/timeouts";

const NOW = 1_764_000_000_000;

const nextId = fixedIdSequence();

/** Group of the owner that other accounts joined, each with a participant of its own. */
type SharedGroup = {
  readonly group: LinkedGroup;
  /** Participant of each member, by account. */
  readonly participants: ReadonlyMap<string, string>;
};

describe.each(DATABASE_KINDS)("members of a group on %s", (kind) => {
  let database: TestDatabase;
  let app: OpenAPIHono;
  let owner: TestAccount;
  let bruno: TestAccount;
  let carol: TestAccount;

  /** Creates a group of the owner, which each account joins with a new participant. */
  async function sharedGroup(members: readonly TestAccount[]): Promise<SharedGroup> {
    return await groupWithMembers(
      app,
      database.db,
      owner,
      nextId(),
      members.map((account, index) => ({ account, name: `Member ${index + 1}` })),
    );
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

  /** Newest change of a group, as the list of groups of an account serves it. */
  async function latestActivity(groupId: string, account: TestAccount): Promise<ActivityEntry | null | undefined> {
    const response = await app.request(`${API_PREFIX}/groups`, { headers: bearer(account.token) });
    const { items } = groupPageSchema.parse(await response.json());

    return items.find(({ id }) => id === groupId)?.summary.latestActivity;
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

  async function listMembers(groupId: string, account: TestAccount): Promise<Response> {
    return await app.request(groupPath(groupId, "/members"), { headers: bearer(account.token) });
  }

  async function setAvatarKey(account: TestAccount, key: string | null): Promise<void> {
    await database.db.updateTable("users").set({ avatar_key: key }).where("id", "=", account.userId).execute();
  }

  async function rename(account: TestAccount, displayName: string): Promise<void> {
    expect((await requestAs(app, "PATCH", `${API_PREFIX}/users/me`, account.token, { displayName })).status).toBe(200);
  }

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
    app = createAccountsApp(database, { rateLimits: {}, now: () => NOW });
    owner = await signUpAccount(app, database, "Owner");
    bruno = await signUpAccount(app, database, "Bruno");
    carol = await signUpAccount(app, database, "Carol");
  }, LONG_SETUP_TIMEOUT_MS);

  afterAll(async () => {
    await database.destroy();
  });

  describe("GET /v1/groups/{groupId}/members", () => {
    test("serves each member account with its participant, display name and photo to a member", async () => {
      const { group, participants } = await sharedGroup([bruno]);
      await setAvatarKey(bruno, "avatar-of-bruno.webp");

      try {
        const response = await listMembers(group.id, bruno);
        const expected: MemberProfile[] = [
          { userId: owner.userId, participantId: group.participantId, displayName: "Owner", avatarUrl: null },
          {
            userId: bruno.userId,
            participantId: participants.get(bruno.userId) ?? "",
            displayName: "Bruno",
            avatarUrl: avatarUrlOf(bruno.userId, "avatar-of-bruno.webp"),
          },
        ].toSorted((first, second) => first.userId.localeCompare(second.userId));

        expect(response.status).toBe(200);
        expect(memberProfileListSchema.parse(await response.json())).toEqual(expected);
      } finally {
        await setAvatarKey(bruno, null);
      }
    });

    test("gives the photo of a member another address once it changes", async () => {
      const { group } = await sharedGroup([bruno]);

      async function photoOfBruno(): Promise<string | null | undefined> {
        const profiles = memberProfileListSchema.parse(await (await listMembers(group.id, owner)).json());

        return profiles.find(({ userId }) => userId === bruno.userId)?.avatarUrl;
      }

      try {
        await setAvatarKey(bruno, "first.webp");
        const first = await photoOfBruno();
        await setAvatarKey(bruno, "second.webp");

        expect(first).toBeString();
        expect(await photoOfBruno()).not.toBe(first);
      } finally {
        await setAvatarKey(bruno, null);
      }
    });

    test("refuses an account outside the group and a removed member with 404 not_found", async () => {
      const { group } = await sharedGroup([bruno]);
      const outsider = await listMembers(group.id, carol);

      expect((await remove(group.id, owner, bruno.userId)).status).toBe(204);

      const removed = await listMembers(group.id, bruno);

      expect([outsider.status, removed.status]).toEqual([404, 404]);
      expect([await errorCode(outsider), await errorCode(removed)]).toEqual(["not_found", "not_found"]);
    });

    test("serves a changed display name to the other members at their next read", async () => {
      const { group } = await sharedGroup([bruno]);
      await rename(bruno, "Bruno Renamed");

      try {
        const members = memberProfileListSchema.parse(await (await listMembers(group.id, owner)).json());

        expect(members.find(({ userId }) => userId === bruno.userId)?.displayName).toBe("Bruno Renamed");
      } finally {
        await rename(bruno, "Bruno");
      }
    });
  });

  describe("POST /v1/groups/{groupId}/leave", () => {
    test("unlinks the participant of a member, who keeps it in the group, with a membership log row", async () => {
      const { group, participants } = await sharedGroup([bruno]);
      const participantId = participants.get(bruno.userId) ?? "";
      const before = (await readLog(database.db, group.id)).length;
      const response = await leave(group.id, bruno);
      const log = (await readLog(database.db, group.id)).slice(before);

      expect(response.status).toBe(204);
      expect(await roles(database.db, group.id)).toEqual({ [owner.userId]: "owner" });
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
      expect(await roles(database.db, group.id)).toEqual({ [owner.userId]: "owner", [bruno.userId]: "member" });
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
      expect(await roles(database.db, group.id)).toEqual({});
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
      expect(await roles(database.db, group.id)).toEqual({ [owner.userId]: "member", [bruno.userId]: "owner" });
      expect(log.map((row) => [row.entity, row.entity_id, row.op, row.summary])).toEqual([
        [
          "membership",
          owner.userId,
          "upsert",
          JSON.stringify({ participantId: participants.get(owner.userId), role: "member", fields: ["role"] }),
        ],
        [
          "membership",
          bruno.userId,
          "upsert",
          JSON.stringify({ participantId: participants.get(bruno.userId), role: "owner", fields: ["role"] }),
        ],
      ]);
      expect(await latestActivity(group.id, owner)).toMatchObject({
        entity: "membership",
        entityId: participants.get(bruno.userId),
        summary: { role: "owner", fields: ["role"] },
      });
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
      expect((await roles(database.db, group.id))[owner.userId]).toBe("owner");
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
      expect(await roles(database.db, group.id)).toEqual({ [owner.userId]: "owner", [carol.userId]: "member" });
      expect(await participantState(group.id, participantId)).toEqual([false, false]);
      expect(log).toMatchObject([
        {
          entity: "group",
          entity_id: group.id,
          op: "upsert",
          summary: JSON.stringify({ fields: ["invitationToken"] }),
        },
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
      expect(await latestActivity(group.id, carol)).toMatchObject({ entity: "membership", op: "delete" });
    });

    test("replaces the invitation link, so that the removed account cannot join again with the former one", async () => {
      const { group } = await sharedGroup([bruno, carol]);
      const formerToken = await joinTokenOf(database.db, group.id);

      await remove(group.id, owner, bruno.userId);

      const rejoin = await requestAs(app, "POST", joinPath(formerToken), bruno.token, { withoutParticipant: true });
      const { invitationToken } = groupSchema.parse(await (await readGroup(group.id, carol)).json());

      expect(rejoin.status).toBe(404);
      expect(await errorCode(rejoin)).toBe("not_found");
      expect(invitationToken).not.toBe(formerToken);
      expect(invitationToken).toBe(await joinTokenOf(database.db, group.id));
    });

    test("leaves the settings of the group as they were: a change made before the removal is still applied", async () => {
      const { group } = await sharedGroup([bruno, carol]);
      const { rev } = groupSchema.parse(await (await readGroup(group.id, carol)).json());
      const edit = mutationOf("group.update", { mutationId: nextId(), baseRev: rev, title: "Lisbon" });

      await remove(group.id, owner, bruno.userId);

      const results = await postMutations(app, carol, group.id, [edit]);

      expect(results).toMatchObject([{ status: "applied", rev: rev + 1 }]);
      expect(groupSchema.parse(await (await readGroup(group.id, carol)).json()).title).toBe("Lisbon");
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
      expect(await roles(database.db, group.id)).toEqual({ [owner.userId]: "owner", [bruno.userId]: "member" });
      expect(log).toMatchObject([{ entity: "group", entity_id: group.id, op: "delete", actor_user_id: owner.userId }]);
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
      const token = await joinTokenOf(database.db, group.id);

      await deleteGroup(group.id, owner);

      const list = await app.request(`${API_PREFIX}/groups`, { headers: bearer(bruno.token) });
      const preview = await app.request(`${API_PREFIX}/invitations/${token}`, { headers: bearer(carol.token) });

      expect(groupPageSchema.parse(await list.json()).items.map((item) => item.id)).not.toContain(group.id);
      expect(preview.status).toBe(404);
    });

    test("leaves a group of a single member out of the list of its owner, who gets 410 on it", async () => {
      const { group } = await sharedGroup([]);

      await deleteGroup(group.id, owner);

      const list = await app.request(`${API_PREFIX}/groups`, { headers: bearer(owner.token) });

      expect(groupPageSchema.parse(await list.json()).items.map((item) => item.id)).not.toContain(group.id);
      expect((await readGroup(group.id, owner)).status).toBe(410);
    });

    test("answers 204 and logs the error of a listener of the group log that throws after the commit", async () => {
      const { group } = await sharedGroup([]);
      const failingApp = createAccountsApp(
        database,
        { rateLimits: {}, now: () => NOW },
        {
          onGroupLogAdvanced: () => {
            throw new Error("The listener fails.");
          },
        },
      );
      const logs = captureLogs("error");

      try {
        const response = await requestAs(failingApp, "DELETE", groupPath(group.id), owner.token);

        expect(response.status).toBe(204);
        expect(logs.lines.join("\n")).toContain("failed after the write was committed");
      } finally {
        stopCapturingLogs();
      }

      expect((await readGroup(group.id, owner)).status).toBe(410);
    });
  });
});
